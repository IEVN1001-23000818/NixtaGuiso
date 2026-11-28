import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { BarraInferior } from '../../../compartidos/barra-inferior/barra-inferior';
import { BarraSuperior } from '../../../compartidos/barra-superior/barra-superior';
import { MenuLateral } from '../../../compartidos/menu-lateral/menu-lateral';
import { AuthRolService } from '../../../servicios/auth-rol.service';
import { CarritoService } from '../../../servicios/carrito.service';
import { CatalogoService, ProductoCatalogo } from '../../../servicios/catalogo.service';

interface ProductoEspecial {
  id_producto: number;
  cantidad: number;
  precio_unitario: number;
  nombre: string;
}

@Component({
  imports: [FormsModule, RouterLink, BarraSuperior, BarraInferior, MenuLateral],
  selector: 'app-formulario-especial',
  styleUrl: './formulario-especial.css',
  templateUrl: './formulario-especial.html',
})
export class FormularioEspecial implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly authRol = inject(AuthRolService);
  private readonly carritoService = inject(CarritoService);
  private readonly catalogoService = inject(CatalogoService);

  private readonly apiUrl = 'http://localhost:5000/api/programaciones';

  menuAbierto = false;
  enviando = signal<boolean>(false);
  mensajeEstado = signal<string>('');
  errorMensaje = signal<string>('');

  productosDisponibles = signal<ProductoCatalogo[]>(this.catalogoService.productosRespaldo);

  idProductoSeleccionado = 1;
  cantidad = 1;

  productosSeleccionados: ProductoEspecial[] = [];

  fechaProgramada = '';
  horaEntrega = '10:00';
  direccionEntrega = '';
  especificaciones = '';

  async ngOnInit(): Promise<void> {
    const usuario = this.authRol.usuario();

    const guardada = this.carritoService.cargarDireccionUsuario(
      usuario?.id_usuario ?? null
    );

    this.direccionEntrega =
      guardada.calle ||
      usuario?.cliente?.direccion?.trim() ||
      '';

    const manana = new Date(Date.now() + 86400000);
    this.fechaProgramada = manana.toISOString().slice(0, 10);

    const nivel = usuario?.cliente?.nivel_b2b ?? 1;

    const lista = await this.catalogoService.obtenerProductos(
      this.authRol.tipoCuenta(),
      nivel
    );

    if (lista.length > 0) {
      this.productosDisponibles.set(lista);
      this.idProductoSeleccionado = lista[0].id;
    }
  }

  productoSeleccionado(): ProductoCatalogo | undefined {
    return this.productosDisponibles().find(
      p => p.id === Number(this.idProductoSeleccionado)
    );
  }

  pasoProducto(producto?: ProductoCatalogo): number {
    const unidad = (producto?.unidad || '').toLowerCase();

    return unidad.includes('1 kg') || unidad.trim() === 'kg'
      ? 0.5
      : 1;
  }

  minimoProducto(producto?: ProductoCatalogo): number {
    return this.pasoProducto(producto);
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
        `${producto.nombre} está agotado o no tiene insumos suficientes.`
      );
      return;
    }

    const existente = this.productosSeleccionados.find(
      p => p.id_producto === producto.id
    );

    const cantidadNueva = Number(this.cantidad);

    const validacion = await this.carritoService.validarDisponibilidadAdicion(
      producto,
      existente
        ? existente.cantidad + cantidadNueva
        : cantidadNueva
    );

    if (!validacion.ok) {
      this.errorMensaje.set(
        validacion.mensaje || 'No hay existencia suficiente.'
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

    this.productosSeleccionados = [...this.productosSeleccionados];
    this.cantidad = 1;

    this.mensajeEstado.set(`${producto.nombre} agregado.`);
  }

  quitarProducto(idProducto: number): void {
    this.productosSeleccionados = this.productosSeleccionados.filter(
      p => p.id_producto !== idProducto
    );
  }

  cambiarCantidad(item: ProductoEspecial, nuevaCantidad: number): void {
    const producto = this.productosDisponibles().find(
      p => p.id === item.id_producto
    );

    if (!producto) return;

    const minimo = this.minimoProducto(producto);
    const paso = this.pasoProducto(producto);

    if (!Number.isFinite(nuevaCantidad) || nuevaCantidad < minimo) {
      item.cantidad = minimo;
    } else {
      item.cantidad = paso === 0.5
        ? Math.round(nuevaCantidad * 2) / 2
        : Math.round(nuevaCantidad);
    }

    this.productosSeleccionados = [...this.productosSeleccionados];
  }

  totalEstimado(): number {
    return this.productosSeleccionados.reduce(
      (total, item) =>
        total + item.cantidad * item.precio_unitario,
      0
    );
  }

  async enviarPedidoEspecial(event: Event): Promise<void> {
    event.preventDefault();

    if (this.enviando()) return;

    this.errorMensaje.set('');
    this.mensajeEstado.set('');

    if (!this.authRol.usuario()) {
      this.errorMensaje.set(
        'Inicia sesión para registrar un pedido especial.'
      );
      return;
    }

    if (!this.fechaProgramada || !this.direccionEntrega.trim()) {
      this.errorMensaje.set(
        'Completa la fecha y dirección de entrega.'
      );
      return;
    }

    if (!this.especificaciones.trim()) {
      this.errorMensaje.set(
        'Describe las especificaciones de tu pedido.'
      );
      return;
    }

    if (this.productosSeleccionados.length === 0) {
      this.errorMensaje.set(
        'Agrega al menos un producto al pedido especial.'
      );
      return;
    }

    this.enviando.set(true);

    try {
      const respuesta = await firstValueFrom(
        this.http.post<{ exito?: boolean; mensaje?: string }>(
          this.apiUrl,
          {
            tipo_solicitud: 'especial',
            frecuencia: 'unica',
            fecha_programada: this.fechaProgramada,
            hora_entrega: this.horaEntrega,
            direccion_entrega: this.direccionEntrega.trim(),
            notas: this.especificaciones.trim(),
            items: this.productosSeleccionados.map(item => ({
              id_producto: item.id_producto,
              cantidad: item.cantidad,
              precio_unitario: item.precio_unitario
            }))
          },
          { withCredentials: true }
        )
      );

      if (!respuesta?.exito) {
        this.errorMensaje.set(
          respuesta?.mensaje || 'No se pudo guardar el pedido especial.'
        );
        return;
      }

      this.mensajeEstado.set(
        'Solicitud de pedido especial registrada correctamente.'
      );

      this.productosSeleccionados = [];
      this.especificaciones = '';

    } catch (error: any) {
      this.errorMensaje.set(
        error?.error?.mensaje ||
        'No se pudo conectar con el servidor.'
      );
    } finally {
      this.enviando.set(false);
    }
  }
}