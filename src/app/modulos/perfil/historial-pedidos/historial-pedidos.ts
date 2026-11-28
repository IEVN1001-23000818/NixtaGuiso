
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BarraInferior } from '../../../compartidos/barra-inferior/barra-inferior';
import { BarraSuperior } from '../../../compartidos/barra-superior/barra-superior';
import { MenuLateral } from '../../../compartidos/menu-lateral/menu-lateral';
import { PedidoHistorialItem, PedidosService } from '../../../servicios/pedidos.service';

@Component({
  imports: [
    FormsModule,
    RouterLink,
    BarraSuperior,
    BarraInferior,
    MenuLateral,
  ],
  selector: 'app-historial-pedidos',
  styleUrl: './historial-pedidos.css',
  templateUrl: './historial-pedidos.html',
})
export class HistorialPedidos implements OnInit {
  private readonly pedidosService = inject(PedidosService);

  menuAbierto = false;
  cargando = signal<boolean>(true);
  guardandoCalificacion = signal<boolean>(false);

  pedidos = signal<PedidoHistorialItem[]>([]);
  pedidoCalificando = signal<number | null>(null);

  estrellasSeleccionadas = 5;
  comentario = '';

  mensajeEstado = signal('');
  errorMensaje = signal('');

  async ngOnInit(): Promise<void> {
    await this.cargarPedidos();
  }

  async cargarPedidos(): Promise<void> {
    this.cargando.set(true);
    this.errorMensaje.set('');

    try {
      const lista = await this.pedidosService.obtenerHistorial();
      this.pedidos.set(lista);
    } catch {
      this.errorMensaje.set('No se pudo cargar tu historial de pedidos.');
    } finally {
      this.cargando.set(false);
    }
  }

  abrirCalificacion(idPedido: number): void {
    this.pedidoCalificando.set(idPedido);
    this.estrellasSeleccionadas = 5;
    this.comentario = '';
    this.errorMensaje.set('');
    this.mensajeEstado.set('');
  }

  cerrarCalificacion(): void {
    this.pedidoCalificando.set(null);
    this.comentario = '';
    this.estrellasSeleccionadas = 5;
    this.errorMensaje.set('');
  }

  seleccionarEstrellas(cantidad: number): void {
    this.estrellasSeleccionadas = cantidad;
  }

  async enviarCalificacion(idPedido: number): Promise<void> {
    if (this.guardandoCalificacion()) return;

    this.errorMensaje.set('');
    this.mensajeEstado.set('');

    if (this.estrellasSeleccionadas < 1 || this.estrellasSeleccionadas > 5) {
      this.errorMensaje.set('Selecciona una calificación de 1 a 5 estrellas.');
      return;
    }

    if (this.comentario.length > 500) {
      this.errorMensaje.set('El comentario no puede superar los 500 caracteres.');
      return;
    }

    this.guardandoCalificacion.set(true);

    try {
      const mensaje = await this.pedidosService.calificarPedido(
        idPedido,
        this.estrellasSeleccionadas,
        this.comentario
      );

      this.mensajeEstado.set(mensaje);
      this.pedidoCalificando.set(null);
      this.comentario = '';

      await this.cargarPedidos();
    } catch (error: any) {
      this.errorMensaje.set(
        error?.error?.mensaje ||
        error?.message ||
        'No se pudo guardar tu calificación.'
      );
    } finally {
      this.guardandoCalificacion.set(false);
    }
  }

  etiquetaEstado(estado: string): string {
    const limpio = (estado || 'pendiente').toLowerCase();

    const mapa: Record<string, string> = {
      pendiente: 'Pendiente',
      preparando: 'En preparación',
      en_preparacion: 'En preparación',
      en_ruta: 'En camino',
      en_camino: 'En camino',
      entregado: 'Entregado',
      completado: 'Completado',
      cancelado: 'Cancelado',
    };

    return mapa[limpio] ?? estado;
  }
}
