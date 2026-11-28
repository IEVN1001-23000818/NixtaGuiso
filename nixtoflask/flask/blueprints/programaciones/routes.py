
from datetime import date, datetime, timedelta

from flask import Blueprint, request, jsonify, session

from database import mysql
from utils.seguridad import cliente_requerido, login_requerido
from utils.precios import obtener_tipo_cliente, precio_para
from utils.pedidos import (
    ErrorPedido,
    leer_productos,
    calcular_pedido,
    insertar_pedido
)

programaciones_bp = Blueprint('programaciones', __name__)


# ---------------------------------------------------------------------
# FUNCIONES DE APOYO
# ---------------------------------------------------------------------

def formato_hora(valor):
    """Convierte las horas TIME de MySQL a HH:MM."""
    if isinstance(valor, timedelta):
        minutos = int(valor.total_seconds()) // 60
        return f"{minutos // 60:02d}:{minutos % 60:02d}"

    return str(valor)[:5]


def proxima_entrega(programacion):
    """Obtiene la próxima fecha de entrega de una programación activa."""
    if programacion['estado'] != 'activa':
        return None

    fecha = programacion['fecha_inicio']
    hoy = date.today()

    if programacion['frecuencia'] == 'unica':
        return fecha.isoformat() if fecha >= hoy else None

    if fecha >= hoy:
        return fecha.isoformat()

    dias = (fecha.weekday() - hoy.weekday()) % 7
    return (hoy + timedelta(days=dias)).isoformat()


def leer_datos_programacion(cursor, datos, tipo, nivel):
    """Valida y normaliza los datos de una programación."""

    tipo_pedido = datos.get('tipo')
    frecuencia = datos.get('frecuencia', 'unica')
    direccion = str(datos.get('direccion_entrega', '') or '').strip()
    notas = str(datos.get('notas', '') or '').strip()

    if tipo_pedido not in ('evento', 'negocio'):
        raise ErrorPedido(
            'Selecciona si es un evento o abasto de negocio.'
        )

    if tipo_pedido == 'negocio' and tipo != 'B2B':
        raise ErrorPedido(
            'Las cuentas Hogar solo pueden programar eventos.'
        )

    if frecuencia not in ('unica', 'semanal'):
        raise ErrorPedido(
            'La frecuencia debe ser una sola vez o semanal.'
        )

    try:
        fecha_inicio = datetime.strptime(
            str(datos.get('fecha_inicio', '')),
            '%Y-%m-%d'
        ).date()
    except ValueError:
        raise ErrorPedido(
            'La fecha debe tener el formato AAAA-MM-DD.'
        )

    if fecha_inicio <= date.today():
        raise ErrorPedido(
            'La fecha de entrega debe ser a partir de mañana.'
        )

    try:
        hora_desde = datetime.strptime(
            str(datos.get('hora_desde', '')),
            '%H:%M'
        ).time()

        hora_hasta = datetime.strptime(
            str(datos.get('hora_hasta', '')),
            '%H:%M'
        ).time()
    except ValueError:
        raise ErrorPedido(
            'Las horas deben tener el formato HH:MM.'
        )

    if hora_hasta <= hora_desde:
        raise ErrorPedido(
            'La hora final debe ser posterior a la hora inicial.'
        )

    if len(direccion) < 5:
        raise ErrorPedido('Escribe la dirección de entrega.')

    cantidades = leer_productos(datos)

    calculo = calcular_pedido(
        cursor,
        session['id_cliente'],
        tipo,
        nivel,
        cantidades
    )

    if not calculo['cumple_minimo']:
        raise ErrorPedido(calculo['mensaje_minimo'])

    return {
        'tipo': tipo_pedido,
        'frecuencia': frecuencia,
        'fecha_inicio': fecha_inicio,
        'hora_desde': hora_desde,
        'hora_hasta': hora_hasta,
        'direccion': direccion,
        'notas': notas or None,
        'cantidades': cantidades
    }


def guardar_detalle(cursor, id_programacion, cantidades):
    """Guarda los productos asociados a una programación."""

    cursor.execute(
        """
        DELETE FROM detalle_programacion
        WHERE id_programacion = %s
        """,
        (id_programacion,)
    )

    for id_producto, cantidad in cantidades.items():
        cursor.execute(
            """
            INSERT INTO detalle_programacion
                (id_programacion, id_producto, cantidad)
            VALUES (%s, %s, %s)
            """,
            (id_programacion, id_producto, cantidad)
        )


def obtener_programacion_propia(cursor, id_programacion):
    """Obtiene una programación perteneciente al cliente de la sesión."""

    cursor.execute(
        """
        SELECT *
        FROM programaciones
        WHERE id_programacion = %s
          AND id_cliente = %s
        """,
        (id_programacion, session['id_cliente'])
    )

    return cursor.fetchone()


def generar_entregas_pendientes(cursor, programacion):
    """
    Genera registros pendientes en entregas_programadas.

    No crea pedidos, no cobra y no descuenta inventario.
    Las entregas se cobran individualmente desde el checkout.
    """

    id_programacion = programacion['id_programacion']
    fecha_inicio = programacion['fecha_inicio']
    frecuencia = programacion['frecuencia']

    if frecuencia == 'unica':
        fechas = [fecha_inicio]

    elif frecuencia == 'semanal':
        hoy = date.today()
        fecha = fecha_inicio

        # Si la fecha inicial ya pasó, se calcula la siguiente
        # fecha que conserva el mismo día de la semana.
        while fecha < hoy:
            fecha += timedelta(days=7)

        # Se generan ocho entregas futuras.
        fechas = []

        for _ in range(8):
            fechas.append(fecha)
            fecha += timedelta(days=7)

    else:
        return

    cursor.execute(
        """
        SELECT
            d.id_producto,
            d.cantidad,
            p.precio_b2c,
            p.precio_b2b_n1,
            p.precio_b2b_n2
        FROM detalle_programacion d
        JOIN productos p
            ON p.id_producto = d.id_producto
        WHERE d.id_programacion = %s
        """,
        (id_programacion,)
    )

    detalle = cursor.fetchall()

    tipo, nivel = obtener_tipo_cliente(cursor)

    total = 0.0

    for item in detalle:
        precio = precio_para(item, tipo, nivel)
        total += precio * float(item['cantidad'])

    total = round(total, 2)

    for fecha in fechas:
        cursor.execute(
            """
            INSERT INTO entregas_programadas
                (id_programacion, fecha_entrega, estado, total)
            VALUES (%s, %s, 'pendiente', %s)
            ON DUPLICATE KEY UPDATE
                total = IF(
                    estado = 'pendiente',
                    VALUES(total),
                    total
                )
            """,
            (id_programacion, fecha, total)
        )


# ---------------------------------------------------------------------
# LISTAR PROGRAMACIONES
# ---------------------------------------------------------------------

@programaciones_bp.route('/api/programaciones', methods=['GET'])
@login_requerido
def listar_programaciones():
    cursor = None

    try:
        cursor = mysql.connection.cursor()

        # El administrador ve las programaciones activas.
        if session.get('rol') == 'admin':

            cursor.execute(
                """
                SELECT
                    pg.*,
                    COALESCE(c.nombre_negocio, u.nombre) AS cliente,
                    u.telefono,
                    c.tipo AS tipo_cliente
                FROM programaciones pg
                JOIN clientes c
                    ON c.id_cliente = pg.id_cliente
                JOIN usuarios u
                    ON u.id_usuario = c.id_usuario
                WHERE pg.estado = 'activa'
                ORDER BY pg.fecha_inicio
                """
            )

            filas = cursor.fetchall()
            programaciones = []

            for fila in filas:
                cursor.execute(
                    """
                    SELECT
                        pr.nombre,
                        pr.presentacion,
                        dp.cantidad
                    FROM detalle_programacion dp
                    JOIN productos pr
                        ON pr.id_producto = dp.id_producto
                    WHERE dp.id_programacion = %s
                    """,
                    (fila['id_programacion'],)
                )

                productos = [
                    {
                        'nombre': item['nombre'],
                        'presentacion': item['presentacion'],
                        'cantidad': float(item['cantidad'])
                    }
                    for item in cursor.fetchall()
                ]

                programaciones.append({
                    'id_programacion': fila['id_programacion'],
                    'tipo': fila['tipo'],
                    'frecuencia': fila['frecuencia'],
                    'fecha_inicio': fila['fecha_inicio'].isoformat(),
                    'estado': fila['estado'],
                    'cliente': fila['cliente'],
                    'tipo_cliente': fila['tipo_cliente'],
                    'telefono': fila['telefono'],
                    'proxima_entrega': proxima_entrega(fila),
                    'hora_desde': formato_hora(fila['hora_desde']),
                    'hora_hasta': formato_hora(fila['hora_hasta']),
                    'direccion_entrega': fila['direccion_entrega'],
                    'notas': fila['notas'],
                    'productos': productos,
                    'resumen': ', '.join(
                        f"{item['cantidad']:g} {item['nombre']}"
                        for item in productos
                    )
                })

            programaciones.sort(
                key=lambda item: item['proxima_entrega'] or '9999'
            )

            return jsonify({
                'exito': True,
                'programaciones': programaciones
            }), 200

        if session.get('rol') != 'cliente':
            return jsonify({
                'exito': False,
                'mensaje': 'Esta función es solo para clientes.'
            }), 403

        tipo, nivel = obtener_tipo_cliente(cursor)

        cursor.execute(
            """
            SELECT *
            FROM programaciones
            WHERE id_cliente = %s
            ORDER BY (estado = 'activa') DESC, fecha_inicio
            """,
            (session['id_cliente'],)
        )

        filas = cursor.fetchall()
        resultado = []

        for prog in filas:
            cursor.execute(
                """
                SELECT
                    d.id_producto,
                    d.cantidad,
                    p.nombre,
                    p.presentacion,
                    p.precio_b2c,
                    p.precio_b2b_n1,
                    p.precio_b2b_n2
                FROM detalle_programacion d
                JOIN productos p
                    ON p.id_producto = d.id_producto
                WHERE d.id_programacion = %s
                ORDER BY d.id_detalle
                """,
                (prog['id_programacion'],)
            )

            detalle = cursor.fetchall()

            productos = []
            subtotal = 0.0

            for item in detalle:
                precio = precio_para(item, tipo, nivel)
                importe = round(
                    precio * float(item['cantidad']),
                    2
                )

                subtotal += importe

                productos.append({
                    'id_producto': item['id_producto'],
                    'nombre': item['nombre'],
                    'presentacion': item['presentacion'],
                    'cantidad': float(item['cantidad']),
                    'precio_unitario': precio,
                    'subtotal': importe
                })

            fecha_proxima = proxima_entrega(prog)

            resultado.append({
                'id_programacion': prog['id_programacion'],
                'tipo': prog['tipo'],
                'frecuencia': prog['frecuencia'],
                'fecha_inicio': prog['fecha_inicio'].isoformat(),
                'hora_desde': formato_hora(prog['hora_desde']),
                'hora_hasta': formato_hora(prog['hora_hasta']),
                'direccion_entrega': prog['direccion_entrega'],
                'notas': prog['notas'],
                'estado': prog['estado'],
                'proxima_entrega': fecha_proxima,
                'subtotal_estimado': round(subtotal, 2),
                'productos': productos,
                'fecha_programada': (
                    fecha_proxima
                    or prog['fecha_inicio'].isoformat()
                ),
                'hora_entrega': formato_hora(prog['hora_desde']),
                'total_estimado': round(subtotal, 2),
                'resumen': ', '.join(
                    f"{item['cantidad']:g} {item['nombre']}"
                    for item in productos
                )
            })

        return jsonify({
            'exito': True,
            'programaciones': resultado
        }), 200

    except Exception as e:
        print('ERROR AL LISTAR PROGRAMACIONES:', str(e))

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudieron obtener las programaciones.'
        }), 500

    finally:
        if cursor:
            cursor.close()


# ---------------------------------------------------------------------
# ADAPTAR DATOS DE LAS PANTALLAS
# ---------------------------------------------------------------------

def adaptar_programacion_pantallas(datos):
    """
    Convierte los datos enviados por calendario, pedido especial
    y cotización B2B al formato que utiliza este backend.
    """

    if 'fecha_programada' not in datos and 'items' not in datos:
        return datos

    hora = str(datos.get('hora_entrega') or '09:00')[:5]

    try:
        h, m = (int(x) for x in hora.split(':'))
        hasta = (
            f"{min(h + 1, 23):02d}:"
            f"{m if h < 23 else 59:02d}"
        )
    except ValueError:
        hora = '09:00'
        hasta = '10:00'

    notas = str(datos.get('notas') or '').strip()

    if datos.get('nombre_negocio'):
        notas = (
            f"Evento o negocio: "
            f"{str(datos['nombre_negocio']).strip()}. {notas}"
        ).strip()

    return {
        'tipo': 'automatico',
        'frecuencia': (
            'semanal'
            if datos.get('frecuencia') == 'semanal'
            else 'unica'
        ),
        'fecha_inicio': datos.get('fecha_programada'),
        'hora_desde': hora,
        'hora_hasta': hasta,
        'direccion_entrega': datos.get('direccion_entrega', ''),
        'notas': notas[:500],
        'productos': [
            {
                'id_producto': item.get('id_producto'),
                'cantidad': item.get('cantidad')
            }
            for item in (datos.get('items') or [])
        ]
    }


# ---------------------------------------------------------------------
# CREAR PROGRAMACIÓN
# ---------------------------------------------------------------------

@programaciones_bp.route('/api/programaciones', methods=['POST'])
@cliente_requerido
def crear_programacion():
    cursor = None

    try:
        datos = adaptar_programacion_pantallas(
            request.get_json(silent=True) or {}
        )

        cursor = mysql.connection.cursor()

        tipo, nivel = obtener_tipo_cliente(cursor)

        if datos.get('tipo') == 'automatico':
            datos['tipo'] = (
                'negocio' if tipo == 'B2B' else 'evento'
            )

        prog = leer_datos_programacion(
            cursor,
            datos,
            tipo,
            nivel
        )

        # Las programaciones únicas esperan el pago.
        # Las semanales quedan activas, pero cada entrega
        # debe pagarse individualmente.
        estado_inicial = (
            'pendiente_pago'
            if prog['frecuencia'] == 'unica'
            else 'activa'
        )

        cursor.execute(
            """
            INSERT INTO programaciones
                (
                    id_cliente,
                    tipo,
                    fecha_inicio,
                    hora_desde,
                    hora_hasta,
                    frecuencia,
                    direccion_entrega,
                    notas,
                    estado
                )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                session['id_cliente'],
                prog['tipo'],
                prog['fecha_inicio'],
                prog['hora_desde'],
                prog['hora_hasta'],
                prog['frecuencia'],
                prog['direccion'],
                prog['notas'],
                estado_inicial
            )
        )

        id_programacion = cursor.lastrowid

        guardar_detalle(
            cursor,
            id_programacion,
            prog['cantidades']
        )

        cursor.execute(
            """
            INSERT INTO notificaciones
                (id_usuario, titulo, mensaje)
            VALUES (%s, %s, %s)
            """,
            (
                session['id_usuario'],
                'Pedido programado',
                (
                    'Agendamos tu entrega para el '
                    f"{prog['fecha_inicio'].strftime('%d/%m/%Y')}."
                )
            )
        )

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'mensaje': 'Pedido programado correctamente.',
            'id_programacion': id_programacion
        }), 201

    except ErrorPedido as e:
        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': e.mensaje
        }), e.codigo

    except Exception as e:
        print('ERROR AL CREAR PROGRAMACION:', str(e))

        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudo programar el pedido.'
        }), 500

    finally:
        if cursor:
            cursor.close()


# ---------------------------------------------------------------------
# EDITAR PROGRAMACIÓN
# ---------------------------------------------------------------------

@programaciones_bp.route(
    '/api/programaciones/<int:id_programacion>',
    methods=['PUT']
)
@cliente_requerido
def editar_programacion(id_programacion):
    cursor = None

    try:
        datos = request.get_json(silent=True) or {}

        cursor = mysql.connection.cursor()

        actual = obtener_programacion_propia(
            cursor,
            id_programacion
        )

        if not actual:
            return jsonify({
                'exito': False,
                'mensaje': 'La programación no existe.'
            }), 404

        if actual['estado'] != 'activa':
            return jsonify({
                'exito': False,
                'mensaje': 'Solo se pueden editar programaciones activas.'
            }), 400

        tipo, nivel = obtener_tipo_cliente(cursor)

        prog = leer_datos_programacion(
            cursor,
            datos,
            tipo,
            nivel
        )

        cursor.execute(
            """
            UPDATE programaciones
            SET
                tipo = %s,
                fecha_inicio = %s,
                hora_desde = %s,
                hora_hasta = %s,
                frecuencia = %s,
                direccion_entrega = %s,
                notas = %s
            WHERE id_programacion = %s
            """,
            (
                prog['tipo'],
                prog['fecha_inicio'],
                prog['hora_desde'],
                prog['hora_hasta'],
                prog['frecuencia'],
                prog['direccion'],
                prog['notas'],
                id_programacion
            )
        )

        guardar_detalle(
            cursor,
            id_programacion,
            prog['cantidades']
        )

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'mensaje': 'Programación actualizada.'
        }), 200

    except ErrorPedido as e:
        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': e.mensaje
        }), e.codigo

    except Exception as e:
        print('ERROR AL EDITAR PROGRAMACION:', str(e))

        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudo actualizar la programación.'
        }), 500

    finally:
        if cursor:
            cursor.close()


# ---------------------------------------------------------------------
# CANCELAR PROGRAMACIÓN
# ---------------------------------------------------------------------

@programaciones_bp.route(
    '/api/programaciones/<int:id_programacion>/cancelar',
    methods=['PUT']
)
@cliente_requerido
def cancelar_programacion(id_programacion):
    cursor = None

    try:
        cursor = mysql.connection.cursor()

        actual = obtener_programacion_propia(
            cursor,
            id_programacion
        )

        if not actual:
            return jsonify({
                'exito': False,
                'mensaje': 'La programación no existe.'
            }), 404

        if actual['estado'] not in ('activa', 'pendiente_pago'):
            return jsonify({
                'exito': False,
                'mensaje': 'La programación ya no está activa.'
            }), 400

        cursor.execute(
            """
            UPDATE programaciones
            SET estado = 'cancelada'
            WHERE id_programacion = %s
            """,
            (id_programacion,)
        )

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'mensaje': 'Programación cancelada.'
        }), 200

    except Exception as e:
        print('ERROR AL CANCELAR PROGRAMACION:', str(e))

        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudo cancelar la programación.'
        }), 500

    finally:
        if cursor:
            cursor.close()


# ---------------------------------------------------------------------
# CONSULTAR ENTREGAS PROGRAMADAS
# ---------------------------------------------------------------------

@programaciones_bp.route(
    '/api/programaciones/<int:id_programacion>/entregas',
    methods=['GET']
)
@cliente_requerido
def listar_entregas_programadas(id_programacion):
    cursor = None

    try:
        cursor = mysql.connection.cursor()

        cursor.execute(
            """
            SELECT
                id_programacion,
                frecuencia,
                fecha_inicio,
                estado
            FROM programaciones
            WHERE id_programacion = %s
              AND id_cliente = %s
            """,
            (
                id_programacion,
                session['id_cliente']
            )
        )

        programacion = cursor.fetchone()

        if not programacion:
            return jsonify({
                'exito': False,
                'mensaje': 'La programación no existe.'
            }), 404

        if programacion['estado'] in ('cancelada', 'finalizada'):
            return jsonify({
                'exito': True,
                'entregas': []
            }), 200

        # Genera las fechas que todavía no existan.
        # Importante: esto NO activa una programación única.
        generar_entregas_pendientes(
            cursor,
            programacion
        )

        cursor.execute(
            """
            SELECT
                id_entrega,
                fecha_entrega,
                estado,
                total,
                id_pedido,
                fecha_pago
            FROM entregas_programadas
            WHERE id_programacion = %s
            ORDER BY fecha_entrega
            """,
            (id_programacion,)
        )

        filas = cursor.fetchall()

        entregas = []

        for fila in filas:
            entregas.append({
                'id_entrega': fila['id_entrega'],
                'fecha_entrega': fila['fecha_entrega'].isoformat(),
                'estado': fila['estado'],
                'total': float(fila['total']),
                'id_pedido': fila['id_pedido'],
                'fecha_pago': (
                    fila['fecha_pago'].isoformat()
                    if fila['fecha_pago']
                    else None
                )
            })

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'entregas': entregas
        }), 200

    except Exception as e:
        print('ERROR AL CONSULTAR ENTREGAS:', str(e))

        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudieron consultar las entregas.'
        }), 500

    finally:
        if cursor:
            cursor.close()


# ---------------------------------------------------------------------
# PAGAR UNA ENTREGA PROGRAMADA
# ---------------------------------------------------------------------

@programaciones_bp.route(
    '/api/programaciones/<int:id_programacion>/pagar-entrega',
    methods=['POST']
)
@cliente_requerido
def pagar_entrega_programada(id_programacion):
    cursor = None

    try:
        datos = request.get_json(silent=True) or {}

        # Reutiliza la validación de tarjeta del checkout normal.
        from blueprints.pedidos.routes import validar_tarjeta

        validar_tarjeta(datos.get('tarjeta'))

        try:
            fecha_entrega = datetime.strptime(
                str(datos.get('fecha_entrega', '')),
                '%Y-%m-%d'
            ).date()
        except ValueError:
            raise ErrorPedido(
                'La fecha de entrega no es válida.'
            )

        telefono = str(
            datos.get('telefono_contacto', '')
        ).strip()

        if not telefono:
            raise ErrorPedido(
                'Captura un teléfono de contacto.'
            )

        cursor = mysql.connection.cursor()

        # Permite pagar tanto una programación semanal activa
        # como una programación única pendiente de pago.
        cursor.execute(
            """
            SELECT *
            FROM programaciones
            WHERE id_programacion = %s
              AND id_cliente = %s
              AND estado IN ('activa', 'pendiente_pago')
            FOR UPDATE
            """,
            (
                id_programacion,
                session['id_cliente']
            )
        )

        programacion = cursor.fetchone()

        if not programacion:
            raise ErrorPedido(
                'La programación no existe, fue cancelada o ya no está disponible.',
                404
            )

        fecha_inicio = programacion['fecha_inicio']

        if fecha_entrega < fecha_inicio:
            raise ErrorPedido(
                'La fecha no pertenece a esta programación.'
            )

        if programacion['frecuencia'] == 'unica':

            if fecha_entrega != fecha_inicio:
                raise ErrorPedido(
                    'Esta programación solo permite una entrega.'
                )

        elif programacion['frecuencia'] == 'semanal':

            diferencia = (fecha_entrega - fecha_inicio).days

            if diferencia % 7 != 0:
                raise ErrorPedido(
                    'La fecha debe corresponder al día semanal programado.'
                )

        if fecha_entrega < date.today():
            raise ErrorPedido(
                'No puedes pagar una entrega con fecha pasada.'
            )

        # Comprueba si ya existe una entrega para esa fecha.
        cursor.execute(
            """
            SELECT
                id_entrega,
                estado,
                id_pedido
            FROM entregas_programadas
            WHERE id_programacion = %s
              AND fecha_entrega = %s
            FOR UPDATE
            """,
            (
                id_programacion,
                fecha_entrega
            )
        )

        entrega_existente = cursor.fetchone()

        if (
            entrega_existente
            and entrega_existente['estado'] == 'pagada'
        ):
            raise ErrorPedido(
                'Esta entrega ya fue pagada y el pedido ya fue generado.',
                409
            )

        # Recupera los productos de la programación.
        cursor.execute(
            """
            SELECT
                id_producto,
                cantidad
            FROM detalle_programacion
            WHERE id_programacion = %s
            """,
            (id_programacion,)
        )

        detalle = cursor.fetchall()

        if not detalle:
            raise ErrorPedido(
                'La programación no tiene productos registrados.'
            )

        cantidades = {
            int(item['id_producto']): float(item['cantidad'])
            for item in detalle
        }

        tipo, nivel = obtener_tipo_cliente(cursor)

        # Valida inventario al momento de cobrar.
        calculo = calcular_pedido(
            cursor,
            session['id_cliente'],
            tipo,
            nivel,
            cantidades,
            modalidad='domicilio',
            bloquear=True
        )

        if not calculo['cumple_minimo']:
            raise ErrorPedido(
                calculo['mensaje_minimo']
            )

        if calculo['faltantes']:
            nombres = ', '.join(
                item['nombre']
                for item in calculo['faltantes']
            )

            raise ErrorPedido(
                'No hay existencia suficiente para esta entrega: '
                + nombres
            )

        # Crea la entrega pendiente si todavía no existe.
        if not entrega_existente:

            cursor.execute(
                """
                INSERT INTO entregas_programadas
                    (
                        id_programacion,
                        fecha_entrega,
                        estado,
                        total
                    )
                VALUES (%s, %s, 'pendiente', %s)
                """,
                (
                    id_programacion,
                    fecha_entrega,
                    calculo['total']
                )
            )

            id_entrega = cursor.lastrowid

        else:
            id_entrega = entrega_existente['id_entrega']

        # Genera el pedido mediante la misma función del checkout.
        id_pedido = insertar_pedido(
            cursor,
            session['id_cliente'],
            session['id_usuario'],
            calculo,
            'domicilio',
            programacion['direccion_entrega'],
            telefono,
            'tarjeta',
            'pagado',
            notas=(
                f"Entrega de programación #{id_programacion} "
                f"para {fecha_entrega.isoformat()}."
            ),
            id_programacion=id_programacion
        )

        # Marca la entrega como pagada.
        cursor.execute(
            """
            UPDATE entregas_programadas
            SET
                estado = 'pagada',
                id_pedido = %s,
                total = %s,
                fecha_pago = NOW()
            WHERE id_entrega = %s
            """,
            (
                id_pedido,
                calculo['total'],
                id_entrega
            )
        )

        # Una programación única solo se activa después del pago.
        if programacion['frecuencia'] == 'unica':
            cursor.execute(
                """
                UPDATE programaciones
                SET estado = 'activa'
                WHERE id_programacion = %s
                  AND estado = 'pendiente_pago'
                """,
                (id_programacion,)
            )

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'mensaje': 'Pago realizado y pedido generado correctamente.',
            'id_entrega': id_entrega,
            'id_pedido': id_pedido,
            'fecha_entrega': fecha_entrega.isoformat(),
            'total': float(calculo['total'])
        }), 201

    except ErrorPedido as e:
        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': e.mensaje
        }), e.codigo

    except Exception as e:
        print('ERROR AL PAGAR ENTREGA PROGRAMADA:', str(e))

        if cursor:
            mysql.connection.rollback()

        return jsonify({
            'exito': False,
            'mensaje': 'No se pudo procesar el pago de la entrega.'
        }), 500

    finally:
        if cursor:
            cursor.close()
