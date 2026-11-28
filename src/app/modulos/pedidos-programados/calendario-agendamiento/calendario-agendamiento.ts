
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { BarraInferior } from '../../../compartidos/barra-inferior/barra-inferior';
import { BarraSuperior } from '../../../compartidos/barra-superior/barra-superior';
import { MenuLateral } from '../../../compartidos/menu-lateral/menu-lateral';

import { AuthRolService } from '../../../servicios/auth-rol.service';
import { CarritoService } from '../../../servicios/carrito.service';
import {
  CatalogoService,
  ProductoCatalogo
} from '../../../servicios/catalogo.service';


export interface PedidoProgramadoItem {
  id_programacion: number;
  frecuencia: string;
  fecha_programada: string;
  hora_entrega: string;
  estado: string;
  direccion_entrega: string;
  total_estimado: number;
  resumen: string;
}

interface RespuestaProgramaciones {
  exito?: boolean;
  id_programacion?: number;
  programaciones?: PedidoProgramadoItem[];
  mensaje?: string;
}

interface EntregaProgramada {
  fecha_entrega: string;
  estado: string;
  total: number;
  id_pedido?: number | null;
}

interface RespuestaEntregas {
  exito?: boolean;
  entregas?: EntregaProgramada[];
  mensaje?: string;
}

interface ProductoProgramacion {
  id_producto: number;
  cantidad: number;
  precio_unitario: number;
  nombre: string;
}


@Component({
  selector: 'app-calendario-agendamiento',
  imports: [
    FormsModule,
    RouterLink,
    BarraSuperior,
    BarraInferior,
    MenuLateral
  ],
  templateUrl: './calendario-agendamiento.html',
  styleUrl: './calendario-agendamiento.css'
})
export class CalendarioAgendamiento implements OnInit {

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly authRol = inject(AuthRolService);
  private readonly carritoService = inject(CarritoService);
  private readonly catalogoService = inject(CatalogoService);

  private readonly apiUrl =
    'http://localhost:5000/api/programaciones';

  menuAbierto = false;

  cargando = signal<boolean>(true);
  guardando = signal<boolean>(false);

  mensajeEstado = signal<string>('');
  errorMensaje = signal<string>('');

  programaciones = signal<PedidoProgramadoItem[]>([]);

  productosDisponibles = signal<ProductoCatalogo[]>(
    this.catalogoService.productosRespaldo
  );

  idProductoSeleccionado = 1;
  cantidad = 1;

  productosSeleccionados: ProductoProgramacion[] = [];

  frecuencia: 'unica' | 'semanal' = 'semanal';

  fechaProgramada = '';
  horaEntrega = '09:00';
  direccionEntrega = '';

  entregasPorProgramacion: Record<number, EntregaProgramada[]> = {};


  async ngOnInit(): Promise<void> {
    const usuario = this.authRol.usuario();

    const guardada = this.carritoService.cargarDireccionUsuario(
      usuario?.id_usuario ?? null
    );

    this.direccionEntrega =
      guardada.calle ||
      usuario?.cliente?.direccion?.trim() ||
      '';

    const manana = new Date();
    manana.setDate(manana.getDate() + 1);

    // Evita desfases de fecha por conversión UTC.
    const anio = manana.getFullYear();
    const mes = String(manana.getMonth() + 1).padStart(2, '0');
    const dia = String(manana.getDate()).padStart(2, '0');

    this.fechaProgramada = `${anio}-${mes}-${dia}`;

    await this.cargarDatos();
  }


  productoSeleccionado(): ProductoCatalogo | undefined {
    return this.productosDisponibles().find(
      producto => producto.id === Number(this.idProductoSeleccionado)
    );
  }

  productoDe(idProducto: number): ProductoCatalogo | undefined {
  return this.productosDisponibles().find(
    producto => producto.id === idProducto
  );
}

  pasoProducto(prod?: ProductoCatalogo): number {
    const unidad = (prod?.unidad || '').toLowerCase();

    return unidad.includes('1 kg') || unidad.trim() === 'kg'
      ? 0.5
      : 1;
  }


  minimoProducto(prod?: ProductoCatalogo): number {
    return this.pasoProducto(prod);
  }


  alCambiarProducto(): void {
    this.errorMensaje.set('');
    this.normalizarCantidad();
  }


  normalizarCantidad(): void {
    const producto = this.productoSeleccionado();

    const minimo = this.minimoProducto(producto);
    const paso = this.pasoProducto(producto);
    const numero = Number(this.cantidad);

    if (!Number.isFinite(numero) || numero < minimo) {
      this.cantidad = minimo;
      return;
    }

    this.cantidad = paso === 0.5
      ? Math.round(numero * 2) / 2
      : Math.round(numero);
  }


  async cargarDatos(): Promise<void> {
    this.cargando.set(true);

    try {
      const nivel =
        this.authRol.usuario()?.cliente?.nivel_b2b ?? 1;

      const lista = await this.catalogoService.obtenerProductos(
        this.authRol.tipoCuenta(),
        nivel
      );

      if (lista.length > 0) {
        this.productosDisponibles.set(lista);

        if (!lista.some(
          producto => producto.id === this.idProductoSeleccionado
        )) {
          this.idProductoSeleccionado = lista[0].id;
        }
      }

      const respuesta = await firstValueFrom(
        this.http.get<RespuestaProgramaciones>(
          this.apiUrl,
          { withCredentials: true }
        )
      );

      if (
        respuesta?.exito &&
        Array.isArray(respuesta.programaciones)
      ) {
        this.programaciones.set(respuesta.programaciones);

        this.entregasPorProgramacion = {};

        await Promise.all(
          respuesta.programaciones.map(programacion =>
            this.cargarEntregasProgramacion(
              programacion.id_programacion
            )
          )
        );
      } else {
        this.programaciones.set([]);
      }

    } catch (error) {
      console.error('Error al cargar programaciones:', error);
      this.programaciones.set([]);

    } finally {
      this.cargando.set(false);
    }
  }


  async agregarProducto(): Promise<void> {
    this.errorMensaje.set('');

    const producto = this.productoSeleccionado();

    if (!producto) {
      this.errorMensaje.set('Selecciona un producto.');
      return;
    }

    this.normalizarCantidad();

    if (producto.agotado) {
      this.errorMensaje.set(
        `${producto.nombre} está agotado.`
      );
      return;
    }

    const existente = this.productosSeleccionados.find(
      item => item.id_producto === producto.id
    );

    const cantidadNueva = Number(this.cantidad);

    const validacion =
      await this.carritoService.validarDisponibilidadAdicion(
        producto,
        existente
          ? existente.cantidad + cantidadNueva
          : cantidadNueva
      );

    if (!validacion.ok) {
      this.errorMensaje.set(
        validacion.mensaje ||
        'No hay existencia suficiente.'
      );
      return;
    }

    if (existente) {
      existente.cantidad += cantidadNueva;

    } else {
      this.productosSeleccionados.push({
        id_producto: producto.id,
        cantidad: cantidadNueva,
        precio_unitario: Number(producto.precio),
        nombre: producto.nombre
      });
    }

    this.productosSeleccionados = [
      ...this.productosSeleccionados
    ];

    this.cantidad = 1;

    this.mensajeEstado.set(
      `${producto.nombre} agregado al pedido.`
    );
  }


  quitarProducto(idProducto: number): void {
    this.productosSeleccionados =
      this.productosSeleccionados.filter(
        item => item.id_producto !== idProducto
      );
  }


  cambiarCantidad(
    item: ProductoProgramacion,
    nuevaCantidad: number
  ): void {
    const producto = this.productosDisponibles().find(
      p => p.id === item.id_producto
    );

    if (!producto) {
      return;
    }

    const paso = this.pasoProducto(producto);
    const minimo = this.minimoProducto(producto);

    if (
      !Number.isFinite(nuevaCantidad) ||
      nuevaCantidad < minimo
    ) {
      item.cantidad = minimo;

    } else {
      item.cantidad = paso === 0.5
        ? Math.round(nuevaCantidad * 2) / 2
        : Math.round(nuevaCantidad);
    }

    this.productosSeleccionados = [
      ...this.productosSeleccionados
    ];
  }


  totalEstimado(): number {
    return this.productosSeleccionados.reduce(
      (total, item) =>
        total + item.cantidad * item.precio_unitario,
      0
    );
  }


  async guardarProgramacion(event: Event): Promise<void> {
    event.preventDefault();

    if (this.guardando()) {
      return;
    }

    this.errorMensaje.set('');
    this.mensajeEstado.set('');

    if (!this.authRol.usuario()) {
      this.errorMensaje.set(
        'Inicia sesión para agendar un pedido.'
      );
      return;
    }

    if (
      !this.fechaProgramada ||
      !this.direccionEntrega.trim()
    ) {
      this.errorMensaje.set(
        'Completa la fecha y dirección de entrega.'
      );
      return;
    }

    if (this.productosSeleccionados.length === 0) {
      this.errorMensaje.set(
        'Agrega al menos un producto al pedido.'
      );
      return;
    }

    this.guardando.set(true);

    try {
      const respuesta = await firstValueFrom(
        this.http.post<RespuestaProgramaciones>(
          this.apiUrl,
          {
            tipo_solicitud: 'calendario',
            frecuencia: this.frecuencia,
            fecha_programada: this.fechaProgramada,
            hora_entrega: this.horaEntrega,
            direccion_entrega: this.direccionEntrega.trim(),

            items: this.productosSeleccionados.map(item => ({
              id_producto: item.id_producto,
              cantidad: item.cantidad,
              precio_unitario: item.precio_unitario
            }))
          },
          { withCredentials: true }
        )
      );

      if (!respuesta?.exito || !respuesta.id_programacion) {
        this.errorMensaje.set(
          respuesta?.mensaje ||
          'No se pudo programar el pedido.'
        );
        return;
      }

      const idProgramacion = respuesta.id_programacion;

      // Limpia los productos del formulario.
      this.productosSeleccionados = [];

      // Una entrega única se manda directamente al checkout.
      if (this.frecuencia === 'unica') {
        this.mensajeEstado.set(
          'Programación registrada. Continúa al pago de tu entrega.'
        );

        await this.router.navigate(
          ['/checkout/metodo-pago'],
          {
            queryParams: {
              programacion: idProgramacion,
              fecha: this.fechaProgramada
            }
          }
        );

        return;
      }

      // Las programaciones semanales se pagan desde su lista
      // de entregas, una fecha a la vez.
      this.mensajeEstado.set(
        'Programación semanal registrada. Paga cada entrega desde el calendario.'
      );

      await this.cargarDatos();

    } catch (error: any) {
      console.error('Error al guardar programación:', error);

      this.errorMensaje.set(
        error?.error?.mensaje ||
        'No se pudo conectar con el servidor.'
      );

    } finally {
      this.guardando.set(false);
    }
  }


  etiquetaFrecuencia(frecuencia: string): string {
    const mapa: Record<string, string> = {
      unica: 'Una vez',
      semanal: 'Semanal'
    };

    return mapa[(frecuencia || '').toLowerCase()] ?? frecuencia;
  }


  /**
   * Abre el checkout existente.
   * No procesa el pago dentro del calendario.
   */
irAPagar(idProgramacion: number, fechaEntrega: string): void {
  this.router.navigate(['/checkout/pago'], {
    queryParams: {
      programacion: idProgramacion,
      fecha: fechaEntrega
    }
  });
}


  /**
   * Consulta las entregas pendientes y pagadas
   * correspondientes a una programación.
   */
  private async cargarEntregasProgramacion(
    id: number
  ): Promise<void> {

    try {
      const respuesta = await firstValueFrom(
        this.http.get<RespuestaEntregas>(
          `${this.apiUrl}/${id}/entregas`,
          { withCredentials: true }
        )
      );

      this.entregasPorProgramacion = {
        ...this.entregasPorProgramacion,
        [id]: respuesta.entregas || []
      };

    } catch (error) {
      console.error(
        `Error al cargar entregas de programación ${id}:`,
        error
      );

      this.entregasPorProgramacion = {
        ...this.entregasPorProgramacion,
        [id]: []
      };
    }
  }

}
