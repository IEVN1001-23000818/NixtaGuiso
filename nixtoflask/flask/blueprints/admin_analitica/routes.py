from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from flask import Blueprint, request, jsonify
from database import mysql
from utils.seguridad import admin_requerido


admin_analitica_bp = Blueprint('admin_analitica', __name__)


# ---------------------------------------------------------
# UTILIDADES
# ---------------------------------------------------------

def respuesta_error(mensaje, codigo=400):
    return jsonify({'exito': False, 'mensaje': mensaje}), codigo


def decimal_valido(valor, minimo=0):
    try:
        numero = Decimal(str(valor))
        if not numero.is_finite() or numero < minimo:
            return None
        return numero
    except (InvalidOperation, TypeError, ValueError):
        return None


def fecha_valida(valor, defecto):
    if not valor:
        return defecto
    try:
        return datetime.strptime(str(valor), '%Y-%m-%d').date()
    except ValueError:
        return None


def cursor_db():
    return mysql.connection.cursor()


def cerrar(cursor):
    if cursor:
        cursor.close()


def error_servidor(nombre, error):
    print(f'ERROR {nombre}: {error}')
    try:
        mysql.connection.rollback()
    except Exception:
        pass
    return respuesta_error('Ocurrió un error al procesar la solicitud', 500)


# ---------------------------------------------------------
# VENTAS Y RENDIMIENTO
# ---------------------------------------------------------


@admin_analitica_bp.route('/api/admin/analitica/ventas', methods=['GET'])
@admin_requerido
def ventas():
    cursor = None
    try:
        hoy = date.today()
        inicio = fecha_valida(
            request.args.get('desde'),
            hoy.replace(day=1)
        )
        fin = fecha_valida(request.args.get('hasta'), hoy)

        if not inicio or not fin or inicio > fin:
            return respuesta_error('El periodo de fechas no es válido')

        cursor = cursor_db()

        # -------------------------------------------------
        # 1. RESUMEN GENERAL
        # Cada pedido se cuenta una sola vez.
        # -------------------------------------------------
        cursor.execute("""
            SELECT
                COUNT(*) AS pedidos,
                COALESCE(SUM(p.total), 0) AS ventas,
                COALESCE(SUM(p.subtotal), 0) AS ventas_productos,
                COALESCE(SUM(p.costo_envio), 0) AS ingresos_envio,
                COALESCE(SUM(p.descuento), 0) AS descuentos,
                COALESCE(AVG(p.total), 0) AS ticket_promedio,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2C'
                    THEN p.total ELSE 0 END
                ), 0) AS ventas_b2c,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2B'
                    THEN p.total ELSE 0 END
                ), 0) AS ventas_b2b,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2C'
                    THEN 1 ELSE 0 END
                ), 0) AS pedidos_b2c,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2B'
                    THEN 1 ELSE 0 END
                ), 0) AS pedidos_b2b

            FROM pedidos p
            WHERE p.estado = 'entregado'
              AND DATE(p.fecha_pedido) BETWEEN %s AND %s
        """, (inicio, fin))

        resumen = cursor.fetchone()

        # -------------------------------------------------
        # 2. PRODUCTOS VENDIDOS
        # Solo suma cantidades y subtotales de productos.
        # -------------------------------------------------
        cursor.execute("""
            SELECT
                pr.id_producto,
                pr.nombre,
                COALESCE(SUM(dp.cantidad), 0) AS unidades,
                COALESCE(
                    SUM(dp.cantidad * pr.kg_por_unidad), 0
                ) AS kilos,
                COALESCE(SUM(dp.subtotal), 0) AS ventas
            FROM detalle_pedido dp
            INNER JOIN pedidos p
                ON p.id_pedido = dp.id_pedido
            INNER JOIN productos pr
                ON pr.id_producto = dp.id_producto
            WHERE p.estado = 'entregado'
              AND DATE(p.fecha_pedido) BETWEEN %s AND %s
            GROUP BY pr.id_producto, pr.nombre
            ORDER BY ventas DESC
        """, (inicio, fin))

        productos = cursor.fetchall()

        # -------------------------------------------------
        # 3. VENTAS POR DÍA
        # No se une detalle_pedido para evitar duplicaciones.
        # -------------------------------------------------
        cursor.execute("""
            SELECT
                DATE(p.fecha_pedido) AS fecha,
                COUNT(*) AS pedidos,

                COALESCE(SUM(p.subtotal), 0)
                    AS ventas_productos,

                COALESCE(SUM(p.costo_envio), 0)
                    AS ingresos_envio,

                COALESCE(SUM(p.descuento), 0)
                    AS descuentos,

                COALESCE(SUM(p.total), 0)
                    AS ventas,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2C'
                    THEN p.total ELSE 0 END
                ), 0) AS ventas_b2c,

                COALESCE(SUM(
                    CASE WHEN p.tipo_cliente = 'B2B'
                    THEN p.total ELSE 0 END
                ), 0) AS ventas_b2b

            FROM pedidos p
            WHERE p.estado = 'entregado'
              AND DATE(p.fecha_pedido) BETWEEN %s AND %s
            GROUP BY DATE(p.fecha_pedido)
            ORDER BY fecha
        """, (inicio, fin))

        evolucion = cursor.fetchall()

        # -------------------------------------------------
        # 4. KILOS VENDIDOS POR DÍA
        # Consulta separada para no multiplicar los importes
        # de pedidos al relacionarlos con sus productos.
        # -------------------------------------------------
        cursor.execute("""
            SELECT
                DATE(p.fecha_pedido) AS fecha,
                COALESCE(
                    SUM(dp.cantidad * pr.kg_por_unidad), 0
                ) AS kilos
            FROM pedidos p
            INNER JOIN detalle_pedido dp
                ON dp.id_pedido = p.id_pedido
            INNER JOIN productos pr
                ON pr.id_producto = dp.id_producto
            WHERE p.estado = 'entregado'
              AND DATE(p.fecha_pedido) BETWEEN %s AND %s
            GROUP BY DATE(p.fecha_pedido)
            ORDER BY fecha
        """, (inicio, fin))

        kilos_por_dia = cursor.fetchall()

        # -------------------------------------------------
        # 5. DIRECCIONES DE ENTREGA
        # Se conserva el total real de cada pedido.
        # -------------------------------------------------
        cursor.execute("""
            SELECT
                COALESCE(
                    NULLIF(TRIM(p.direccion_entrega), ''),
                    'Sin dirección registrada'
                ) AS zona_registrada,
                COUNT(*) AS pedidos,
                COALESCE(SUM(p.total), 0) AS ventas
            FROM pedidos p
            WHERE p.estado = 'entregado'
              AND p.modalidad = 'domicilio'
              AND DATE(p.fecha_pedido) BETWEEN %s AND %s
            GROUP BY zona_registrada
            ORDER BY ventas DESC
            LIMIT 30
        """, (inicio, fin))

        zonas = cursor.fetchall()

        return jsonify({
            'exito': True,
            'periodo': {
                'desde': str(inicio),
                'hasta': str(fin)
            },
            'resumen': resumen,
            'productos': productos,
            'evolucion': evolucion,
            'kilos_por_dia': kilos_por_dia,
            'zonas': zonas
        })

    except Exception as e:
        return error_servidor('ANALITICA VENTAS', e)
    finally:
        cerrar(cursor)


# ---------------------------------------------------------
# CLIENTES Y RETENCIÓN
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/analitica/clientes', methods=['GET'])
@admin_requerido
def analitica_clientes():
    cursor = None
    try:
        hoy = date.today()
        inicio = fecha_valida(
            request.args.get('desde'),
            hoy.replace(day=1)
        )
        fin = fecha_valida(request.args.get('hasta'), hoy)

        if not inicio or not fin or inicio > fin:
            return respuesta_error('El periodo de fechas no es válido')

        cursor = cursor_db()

        cursor.execute("""
            SELECT
                COUNT(*) AS total,
                SUM(c.tipo = 'B2C') AS clientes_b2c,
                SUM(c.tipo = 'B2B') AS clientes_b2b,
                SUM(u.activo = 1) AS usuarios_activos,
                SUM(u.activo = 0) AS usuarios_inactivos,
                SUM(DATE(u.fecha_registro) BETWEEN %s AND %s)
                    AS nuevos_periodo
            FROM clientes c
            JOIN usuarios u ON u.id_usuario = c.id_usuario
        """, (inicio, fin))
        resumen = cursor.fetchone()

        cursor.execute("""
            SELECT
                COUNT(*) AS clientes_con_pedidos,
                SUM(t.pedidos > 1) AS clientes_recurrentes,
                SUM(t.pedidos = 1) AS clientes_una_compra
            FROM (
                SELECT
                    p.id_cliente,
                    COUNT(*) AS pedidos
                FROM pedidos p
                WHERE p.estado = 'entregado'
                GROUP BY p.id_cliente
            ) t
        """)
        retencion = cursor.fetchone()

        cursor.execute("""
            SELECT
                c.id_cliente,
                u.nombre,
                c.tipo,
                u.fecha_registro,
                u.activo,
                COUNT(p.id_pedido) AS pedidos_entregados,
                COALESCE(SUM(p.total), 0) AS total_comprado,
                MAX(p.fecha_pedido) AS ultima_compra,
                CASE
                    WHEN MAX(p.fecha_pedido) IS NULL THEN 'Sin compras'
                    WHEN MAX(p.fecha_pedido) < DATE_SUB(NOW(), INTERVAL 90 DAY)
                        THEN 'Inactivo por compra'
                    ELSE 'Con compra reciente'
                END AS estado_compra
            FROM clientes c
            JOIN usuarios u ON u.id_usuario = c.id_usuario
            LEFT JOIN pedidos p
                ON p.id_cliente = c.id_cliente
               AND p.estado = 'entregado'
            GROUP BY
                c.id_cliente, u.nombre, c.tipo,
                u.fecha_registro, u.activo
            ORDER BY ultima_compra DESC
            LIMIT 500
        """)
        clientes = cursor.fetchall()

        return jsonify({
            'exito': True,
            'resumen': resumen,
            'retencion': retencion,
            'clientes': clientes
        })

    except Exception as e:
        return error_servidor('ANALITICA CLIENTES', e)
    finally:
        cerrar(cursor)


# ---------------------------------------------------------
# SATISFACCIÓN Y CALIFICACIONES
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/analitica/satisfaccion', methods=['GET'])
@admin_requerido
def satisfaccion():
    cursor = None
    try:
        hoy = date.today()
        inicio = fecha_valida(
            request.args.get('desde'),
            hoy.replace(day=1)
        )
        fin = fecha_valida(request.args.get('hasta'), hoy)

        if not inicio or not fin or inicio > fin:
            return respuesta_error('El periodo de fechas no es válido')

        cursor = cursor_db()

        cursor.execute("""
            SELECT
                COUNT(*) AS total_calificaciones,
                COALESCE(AVG(c.estrellas), 0) AS promedio,
                SUM(c.estrellas = 5) AS cinco_estrellas,
                SUM(c.estrellas = 4) AS cuatro_estrellas,
                SUM(c.estrellas = 3) AS tres_estrellas,
                SUM(c.estrellas = 2) AS dos_estrellas,
                SUM(c.estrellas = 1) AS una_estrella
            FROM calificaciones c
            WHERE DATE(c.fecha) BETWEEN %s AND %s
        """, (inicio, fin))
        resumen = cursor.fetchone()

        cursor.execute("""
            SELECT
                DATE_FORMAT(c.fecha, '%%Y-%%m') AS mes,
                COUNT(*) AS cantidad,
                AVG(c.estrellas) AS promedio
            FROM calificaciones c
            WHERE DATE(c.fecha) BETWEEN %s AND %s
            GROUP BY DATE_FORMAT(c.fecha, '%%Y-%%m')
            ORDER BY mes
        """, (inicio, fin))
        evolucion = cursor.fetchall()

        cursor.execute("""
            SELECT
                c.id_calificacion,
                c.id_pedido,
                c.estrellas,
                c.comentario,
                c.fecha,
                u.nombre AS cliente,
                p.tipo_cliente
            FROM calificaciones c
            JOIN pedidos p ON p.id_pedido = c.id_pedido
            JOIN clientes cl ON cl.id_cliente = p.id_cliente
            JOIN usuarios u ON u.id_usuario = cl.id_usuario
            WHERE DATE(c.fecha) BETWEEN %s AND %s
            ORDER BY c.fecha DESC
            LIMIT 100
        """, (inicio, fin))
        comentarios = cursor.fetchall()

        return jsonify({
            'exito': True,
            'resumen': resumen,
            'evolucion': evolucion,
            'comentarios': comentarios
        })

    except Exception as e:
        return error_servidor('ANALITICA SATISFACCION', e)
    finally:
        cerrar(cursor)


# ---------------------------------------------------------
# CAMPAÑAS DE MARKETING
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/campanas', methods=['GET'])
@admin_requerido
def listar_campanas():
    cursor = None
    try:
        cursor = cursor_db()
        cursor.execute("""
            SELECT
                c.id_campana,
                c.nombre,
                c.canal,
                c.descripcion,
                c.fecha_inicio,
                c.fecha_fin,
                c.presupuesto,
                c.activa,
                c.fecha_creacion,
                COALESCE(g.gasto, 0) AS gasto,
                COALESCE(r.registros, 0) AS registros,
                COALESCE(v.ventas_atribuidas, 0) AS ventas_atribuidas,
                CASE
                    WHEN COALESCE(g.gasto, 0) > 0
                    THEN COALESCE(v.ventas_atribuidas, 0) / g.gasto
                    ELSE 0
                END AS roas
            FROM campanas_mercadeo c
            LEFT JOIN (
                SELECT id_campana, SUM(monto) AS gasto
                FROM gastos_mercadeo
                WHERE id_campana IS NOT NULL
                GROUP BY id_campana
            ) g ON g.id_campana = c.id_campana
            LEFT JOIN (
                SELECT id_campana_origen, COUNT(*) AS registros
                FROM usuarios
                WHERE id_campana_origen IS NOT NULL
                GROUP BY id_campana_origen
            ) r ON r.id_campana_origen = c.id_campana
            LEFT JOIN (
                SELECT id_campana_atribucion, SUM(total) AS ventas_atribuidas
                FROM pedidos
                WHERE estado = 'entregado'
                  AND id_campana_atribucion IS NOT NULL
                GROUP BY id_campana_atribucion
            ) v ON v.id_campana_atribucion = c.id_campana
            ORDER BY c.fecha_creacion DESC
        """)
        campanas = cursor.fetchall()
        return jsonify({'exito': True, 'campanas': campanas})

    except Exception as e:
        return error_servidor('LISTAR CAMPAÑAS', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/campanas', methods=['POST'])
@admin_requerido
def crear_campana():
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        nombre = str(datos.get('nombre') or '').strip()
        canal = str(datos.get('canal') or '').strip().lower()
        descripcion = str(datos.get('descripcion') or '').strip() or None
        presupuesto = decimal_valido(datos.get('presupuesto', 0))

        canales = {
            'meta_ads',
            'google_ads',
            'lead_ads_b2b',
            'promocion',
            'otro'
        }

        if len(nombre) < 3:
            return respuesta_error('El nombre de campaña debe tener al menos 3 caracteres')
        if canal not in canales:
            return respuesta_error('Selecciona un canal válido')
        if presupuesto is None:
            return respuesta_error('El presupuesto no es válido')

        inicio = fecha_valida(datos.get('fecha_inicio'), None)
        fin = fecha_valida(datos.get('fecha_fin'), None)

        if datos.get('fecha_inicio') and not inicio:
            return respuesta_error('La fecha inicial no es válida')
        if datos.get('fecha_fin') and not fin:
            return respuesta_error('La fecha final no es válida')
        if inicio and fin and inicio > fin:
            return respuesta_error('La fecha final no puede ser anterior a la inicial')

        cursor = cursor_db()
        cursor.execute("""
            INSERT INTO campanas_mercadeo
                (nombre, canal, descripcion, fecha_inicio, fecha_fin, presupuesto)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (nombre, canal, descripcion, inicio, fin, presupuesto))

        mysql.connection.commit()
        return jsonify({
            'exito': True,
            'mensaje': 'Campaña creada correctamente',
            'id_campana': cursor.lastrowid
        }), 201

    except Exception as e:
        return error_servidor('CREAR CAMPAÑA', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/campanas/<int:id_campana>', methods=['PUT'])
@admin_requerido
def editar_campana(id_campana):
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        nombre = str(datos.get('nombre') or '').strip()
        canal = str(datos.get('canal') or '').strip().lower()
        presupuesto = decimal_valido(datos.get('presupuesto', 0))
        canales = {
            'meta_ads',
            'google_ads',
            'lead_ads_b2b',
            'promocion',
            'otro'
        }

        if len(nombre) < 3 or canal not in canales or presupuesto is None:
            return respuesta_error('Revisa el nombre, canal y presupuesto')

        inicio = fecha_valida(datos.get('fecha_inicio'), None)
        fin = fecha_valida(datos.get('fecha_fin'), None)

        if datos.get('fecha_inicio') and not inicio:
            return respuesta_error('La fecha inicial no es válida')
        if datos.get('fecha_fin') and not fin:
            return respuesta_error('La fecha final no es válida')
        if inicio and fin and inicio > fin:
            return respuesta_error('La fecha final no puede ser anterior a la inicial')

        activa = 1 if datos.get('activa', True) else 0
        descripcion = str(datos.get('descripcion') or '').strip() or None

        cursor = cursor_db()
        cursor.execute("""
            UPDATE campanas_mercadeo
            SET nombre = %s,
                canal = %s,
                descripcion = %s,
                fecha_inicio = %s,
                fecha_fin = %s,
                presupuesto = %s,
                activa = %s
            WHERE id_campana = %s
        """, (
            nombre, canal, descripcion, inicio, fin,
            presupuesto, activa, id_campana
        ))

        if cursor.rowcount == 0:
            cursor.execute(
                "SELECT id_campana FROM campanas_mercadeo WHERE id_campana = %s",
                (id_campana,)
            )
            if not cursor.fetchone():
                return respuesta_error('La campaña no existe', 404)

        mysql.connection.commit()
        return jsonify({'exito': True, 'mensaje': 'Campaña actualizada'})

    except Exception as e:
        return error_servidor('EDITAR CAMPAÑA', e)
    finally:
        cerrar(cursor)

@admin_analitica_bp.route(
    '/api/admin/campanas/<int:id_campana>',
    methods=['DELETE']
)
@admin_requerido
def eliminar_campana(id_campana):
    cursor = None
    try:
        cursor = cursor_db()

        cursor.execute("""
            SELECT id_campana, activa
            FROM campanas_mercadeo
            WHERE id_campana = %s
        """, (id_campana,))

        campana = cursor.fetchone()

        if not campana:
            return respuesta_error('La campaña no existe', 404)

        cursor.execute("""
            UPDATE campanas_mercadeo
            SET activa = 0
            WHERE id_campana = %s
        """, (id_campana,))

        mysql.connection.commit()

        return jsonify({
            'exito': True,
            'mensaje': 'Campaña desactivada. Su historial se conservó.'
        })

    except Exception as e:
        return error_servidor('DESACTIVAR CAMPAÑA', e)

    finally:
        cerrar(cursor)

# ---------------------------------------------------------
# GASTOS ASOCIADOS A CAMPAÑAS
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/campanas/<int:id_campana>/gastos', methods=['POST'])
@admin_requerido
def crear_gasto_campana(id_campana):
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}
        categoria = str(datos.get('categoria') or '').strip()
        concepto = str(datos.get('concepto') or '').strip()
        monto = decimal_valido(datos.get('monto'))
        fecha_gasto = fecha_valida(datos.get('fecha'), date.today())

        categorias = {
            'infraestructura',
            'empaque',
            'publicidad_b2c',
            'muestras_b2b',
            'lead_ads_b2b',
            'referidos_cupones',
            'bono_primer_pedido'
        }

        if categoria not in categorias:
            return respuesta_error('La categoría del gasto no es válida')
        if len(concepto) < 2:
            return respuesta_error('Escribe el concepto del gasto')
        if monto is None:
            return respuesta_error('El monto no es válido')
        if not fecha_gasto:
            return respuesta_error('La fecha no es válida')

        cursor = cursor_db()
        cursor.execute(
            "SELECT id_campana FROM campanas_mercadeo WHERE id_campana = %s",
            (id_campana,)
        )
        if not cursor.fetchone():
            return respuesta_error('La campaña no existe', 404)

        cursor.execute("""
            INSERT INTO gastos_mercadeo
                (categoria, concepto, monto, fecha, id_campana)
            VALUES (%s, %s, %s, %s, %s)
        """, (categoria, concepto, monto, fecha_gasto, id_campana))

        mysql.connection.commit()
        return jsonify({
            'exito': True,
            'mensaje': 'Gasto asociado a la campaña',
            'id_gasto': cursor.lastrowid
        }), 201

    except Exception as e:
        return error_servidor('GASTO DE CAMPAÑA', e)
    finally:
        cerrar(cursor)


# ---------------------------------------------------------
# COMPETENCIA
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/competencia', methods=['GET'])
@admin_requerido
def listar_competencia():
    cursor = None
    try:
        cursor = cursor_db()
        cursor.execute("""
            SELECT
                id_registro,
                competidor,
                producto_comparable,
                precio,
                cantidad_kg,
                precio_por_kg,
                fecha_observacion,
                fuente,
                observaciones,
                fecha_registro
            FROM competencia_precios
            ORDER BY fecha_observacion DESC, id_registro DESC
        """)
        registros = cursor.fetchall()
        return jsonify({'exito': True, 'registros': registros})

    except Exception as e:
        return error_servidor('LISTAR COMPETENCIA', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/competencia', methods=['POST'])
@admin_requerido
def crear_competencia():
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        competidor = str(datos.get('competidor') or '').strip()
        producto = str(datos.get('producto_comparable') or '').strip()
        precio = decimal_valido(datos.get('precio'))
        kg = decimal_valido(datos.get('cantidad_kg'), Decimal('0.001'))
        fecha_obs = fecha_valida(datos.get('fecha_observacion'), date.today())
        fuente = str(datos.get('fuente') or '').strip() or None
        observaciones = str(datos.get('observaciones') or '').strip() or None

        if len(competidor) < 2 or len(producto) < 2:
            return respuesta_error('Escribe el competidor y el producto comparable')
        if precio is None or kg is None:
            return respuesta_error('El precio y los kilogramos deben ser válidos')
        if not fecha_obs:
            return respuesta_error('La fecha de observación no es válida')

        cursor = cursor_db()
        cursor.execute("""
            INSERT INTO competencia_precios
                (competidor, producto_comparable, precio, cantidad_kg,
                 fecha_observacion, fuente, observaciones)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            competidor, producto, precio, kg, fecha_obs,
            fuente, observaciones
        ))

        mysql.connection.commit()
        return jsonify({
            'exito': True,
            'mensaje': 'Precio de competencia registrado',
            'id_registro': cursor.lastrowid
        }), 201

    except Exception as e:
        return error_servidor('CREAR COMPETENCIA', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/competencia/<int:id_registro>', methods=['PUT'])
@admin_requerido
def editar_competencia(id_registro):
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        competidor = str(datos.get('competidor') or '').strip()
        producto = str(datos.get('producto_comparable') or '').strip()
        precio = decimal_valido(datos.get('precio'))
        kg = decimal_valido(datos.get('cantidad_kg'), Decimal('0.001'))
        fecha_obs = fecha_valida(datos.get('fecha_observacion'), None)
        fuente = str(datos.get('fuente') or '').strip() or None
        observaciones = str(datos.get('observaciones') or '').strip() or None

        if len(competidor) < 2 or len(producto) < 2:
            return respuesta_error('Escribe el competidor y el producto comparable')
        if precio is None or kg is None or not fecha_obs:
            return respuesta_error('Revisa precio, kilogramos y fecha')

        cursor = cursor_db()
        cursor.execute("""
            UPDATE competencia_precios
            SET competidor = %s,
                producto_comparable = %s,
                precio = %s,
                cantidad_kg = %s,
                fecha_observacion = %s,
                fuente = %s,
                observaciones = %s
            WHERE id_registro = %s
        """, (
            competidor, producto, precio, kg, fecha_obs,
            fuente, observaciones, id_registro
        ))

        if cursor.rowcount == 0:
            cursor.execute(
                "SELECT id_registro FROM competencia_precios WHERE id_registro = %s",
                (id_registro,)
            )
            if not cursor.fetchone():
                return respuesta_error('El registro no existe', 404)

        mysql.connection.commit()
        return jsonify({'exito': True, 'mensaje': 'Registro actualizado'})

    except Exception as e:
        return error_servidor('EDITAR COMPETENCIA', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/competencia/<int:id_registro>', methods=['DELETE'])
@admin_requerido
def eliminar_competencia(id_registro):
    cursor = None
    try:
        cursor = cursor_db()
        cursor.execute(
            "DELETE FROM competencia_precios WHERE id_registro = %s",
            (id_registro,)
        )
        if cursor.rowcount == 0:
            return respuesta_error('El registro no existe', 404)

        mysql.connection.commit()
        return jsonify({'exito': True, 'mensaje': 'Registro eliminado'})

    except Exception as e:
        return error_servidor('ELIMINAR COMPETENCIA', e)
    finally:
        cerrar(cursor)


# ---------------------------------------------------------
# CALENDARIO ADMINISTRATIVO
# ---------------------------------------------------------

@admin_analitica_bp.route('/api/admin/calendario', methods=['GET'])
@admin_requerido
def listar_actividades():
    cursor = None
    try:
        desde = request.args.get('desde')
        hasta = request.args.get('hasta')
        estado = request.args.get('estado')

        cursor = cursor_db()

        consulta = """
            SELECT
                id_actividad,
                titulo,
                descripcion,
                categoria,
                DATE_FORMAT(fecha_inicio, '%%Y-%%m-%%dT%%H:%%i') AS fecha_inicio,
                CASE
                    WHEN fecha_fin IS NULL THEN NULL
                    ELSE DATE_FORMAT(fecha_fin, '%%Y-%%m-%%dT%%H:%%i')
                END AS fecha_fin,
                responsable,
                estado,
                porcentaje_cumplimiento,
                observaciones,
                fecha_creacion
            FROM calendario_admin
            WHERE 1 = 1
        """
        parametros = []

        if desde:
            fecha_desde = fecha_valida(desde, None)
            if not fecha_desde:
                return respuesta_error('La fecha inicial no es válida')
            consulta += " AND DATE(fecha_inicio) >= %s"
            parametros.append(fecha_desde)

        if hasta:
            fecha_hasta = fecha_valida(hasta, None)
            if not fecha_hasta:
                return respuesta_error('La fecha final no es válida')
            consulta += " AND DATE(fecha_inicio) <= %s"
            parametros.append(fecha_hasta)

        if estado:
            if estado not in ('pendiente', 'en_proceso', 'completada', 'cancelada'):
                return respuesta_error('El estado no es válido')
            consulta += " AND estado = %s"
            parametros.append(estado)

        consulta += " ORDER BY fecha_inicio ASC"
        cursor.execute(consulta, tuple(parametros))
        actividades = cursor.fetchall()

        return jsonify({'exito': True, 'actividades': actividades})

    except Exception as e:
        return error_servidor('LISTAR CALENDARIO', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/calendario', methods=['POST'])
@admin_requerido
def crear_actividad():
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        titulo = str(datos.get('titulo') or '').strip()
        categoria = str(datos.get('categoria') or '').strip()
        descripcion = str(datos.get('descripcion') or '').strip() or None
        responsable = str(datos.get('responsable') or '').strip() or None
        observaciones = str(datos.get('observaciones') or '').strip() or None
        estado = str(datos.get('estado') or 'pendiente').strip()
        porcentaje = datos.get('porcentaje_cumplimiento', 0)

        try:
            porcentaje = int(porcentaje)
        except (TypeError, ValueError):
            return respuesta_error('El porcentaje debe ser un número entero')

        if not 0 <= porcentaje <= 100:
            return respuesta_error('El cumplimiento debe estar entre 0 y 100')
        if estado not in ('pendiente', 'en_proceso', 'completada', 'cancelada'):
            return respuesta_error('El estado no es válido')
        if len(titulo) < 3 or len(categoria) < 2:
            return respuesta_error('Escribe un título y una categoría')

        inicio_raw = datos.get('fecha_inicio')
        fin_raw = datos.get('fecha_fin')

        try:
            inicio = datetime.fromisoformat(str(inicio_raw))
        except (TypeError, ValueError):
            return respuesta_error('La fecha inicial debe incluir fecha y hora')

        fin = None
        if fin_raw:
            try:
                fin = datetime.fromisoformat(str(fin_raw))
            except ValueError:
                return respuesta_error('La fecha final no es válida')

        if fin and fin < inicio:
            return respuesta_error('La fecha final no puede ser anterior a la inicial')

        cursor = cursor_db()
        cursor.execute("""
            INSERT INTO calendario_admin
                (titulo, descripcion, categoria, fecha_inicio, fecha_fin,
                 responsable, estado, porcentaje_cumplimiento, observaciones)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            titulo, descripcion, categoria, inicio, fin,
            responsable, estado, porcentaje, observaciones
        ))

        mysql.connection.commit()
        return jsonify({
            'exito': True,
            'mensaje': 'Actividad creada correctamente',
            'id_actividad': cursor.lastrowid
        }), 201

    except Exception as e:
        return error_servidor('CREAR ACTIVIDAD', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/calendario/<int:id_actividad>', methods=['PUT'])
@admin_requerido
def editar_actividad(id_actividad):
    cursor = None
    try:
        datos = request.get_json(silent=True) or {}

        titulo = str(datos.get('titulo') or '').strip()
        categoria = str(datos.get('categoria') or '').strip()
        descripcion = str(datos.get('descripcion') or '').strip() or None
        responsable = str(datos.get('responsable') or '').strip() or None
        observaciones = str(datos.get('observaciones') or '').strip() or None
        estado = str(datos.get('estado') or 'pendiente').strip()

        try:
            porcentaje = int(datos.get('porcentaje_cumplimiento', 0))
        except (TypeError, ValueError):
            return respuesta_error('El porcentaje debe ser un entero')

        if len(titulo) < 3 or len(categoria) < 2:
            return respuesta_error('Escribe un título y una categoría')
        if estado not in ('pendiente', 'en_proceso', 'completada', 'cancelada'):
            return respuesta_error('El estado no es válido')
        if not 0 <= porcentaje <= 100:
            return respuesta_error('El cumplimiento debe estar entre 0 y 100')

        try:
            inicio = datetime.fromisoformat(str(datos.get('fecha_inicio')))
        except (TypeError, ValueError):
            return respuesta_error('La fecha inicial no es válida')

        fin = None
        if datos.get('fecha_fin'):
            try:
                fin = datetime.fromisoformat(str(datos.get('fecha_fin')))
            except ValueError:
                return respuesta_error('La fecha final no es válida')

        if fin and fin < inicio:
            return respuesta_error('La fecha final no puede ser anterior a la inicial')

        cursor = cursor_db()
        cursor.execute("""
            UPDATE calendario_admin
            SET titulo = %s,
                descripcion = %s,
                categoria = %s,
                fecha_inicio = %s,
                fecha_fin = %s,
                responsable = %s,
                estado = %s,
                porcentaje_cumplimiento = %s,
                observaciones = %s
            WHERE id_actividad = %s
        """, (
            titulo, descripcion, categoria, inicio, fin,
            responsable, estado, porcentaje, observaciones,
            id_actividad
        ))

        if cursor.rowcount == 0:
            cursor.execute(
                "SELECT id_actividad FROM calendario_admin WHERE id_actividad = %s",
                (id_actividad,)
            )
            if not cursor.fetchone():
                return respuesta_error('La actividad no existe', 404)

        mysql.connection.commit()
        return jsonify({'exito': True, 'mensaje': 'Actividad actualizada'})

    except Exception as e:
        return error_servidor('EDITAR ACTIVIDAD', e)
    finally:
        cerrar(cursor)


@admin_analitica_bp.route('/api/admin/calendario/<int:id_actividad>', methods=['DELETE'])
@admin_requerido
def eliminar_actividad(id_actividad):
    cursor = None
    try:
        cursor = cursor_db()
        cursor.execute(
            "DELETE FROM calendario_admin WHERE id_actividad = %s",
            (id_actividad,)
        )
        if cursor.rowcount == 0:
            return respuesta_error('La actividad no existe', 404)

        mysql.connection.commit()
        return jsonify({'exito': True, 'mensaje': 'Actividad eliminada'})

    except Exception as e:
        return error_servidor('ELIMINAR ACTIVIDAD', e)
    finally:
        cerrar(cursor)