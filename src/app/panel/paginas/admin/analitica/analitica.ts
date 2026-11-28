import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs/operators';
import { forkJoin } from 'rxjs';
import { AnaliticaAdminService } from '../../../servicios/analitica-admin.service';

@Component({
  selector: 'app-analitica-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './analitica.html'
})
export class AnaliticaAdmin implements OnInit {
  private api = inject(AnaliticaAdminService);

  pestana = 'ventas';
  cargando = false;
  mensaje = '';
  error = '';

  hoy = new Date();

  desde = this.fechaActualLocal(
    new Date(this.hoy.getFullYear(), this.hoy.getMonth(), 1)
  );

  hasta = this.fechaActualLocal(this.hoy);

  ventasData: any = null;
  clientesData: any = null;
  satisfaccionData: any = null;

  campanas: any[] = [];
  competencia: any[] = [];
  actividades: any[] = [];

  // Edición de campañas
  campanaEditandoId: number | null = null;

  campanaEditada: any = {
    nombre: '',
    canal: 'meta_ads',
    descripcion: '',
    fecha_inicio: '',
    fecha_fin: '',
    presupuesto: 0,
    activa: 1
  };

  // Edición de competencia
  competenciaEditandoId: number | null = null;

  competenciaEditada: any = {
    competidor: '',
    producto_comparable: '',
    precio: 0,
    cantidad_kg: 1,
    fecha_observacion: '',
    fuente: '',
    observaciones: ''
  };

  // Calendario
  mostrarFormularioActividad = false;

  mesCalendario = new Date(
    this.hoy.getFullYear(),
    this.hoy.getMonth(),
    1
  );

  fechaSeleccionada = this.fechaActualLocal(this.hoy);

  diasSemana = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  canales = [
    { valor: 'meta_ads', texto: 'Meta Ads' },
    { valor: 'google_ads', texto: 'Google Ads' },
    { valor: 'lead_ads_b2b', texto: 'Lead Ads B2B' },
    { valor: 'promocion', texto: 'Promoción' },
    { valor: 'otro', texto: 'Otro' }
  ];

  nuevaCampana: any = {
    nombre: '',
    canal: 'meta_ads',
    descripcion: '',
    fecha_inicio: this.desde,
    fecha_fin: '',
    presupuesto: 0
  };

  nuevoGasto: any = {
    id_campana: 0,
    categoria: 'publicidad_b2c',
    concepto: '',
    monto: 0,
    fecha: this.hasta
  };

  nuevoCompetidor: any = {
    competidor: '',
    producto_comparable: '',
    precio: 0,
    cantidad_kg: 1,
    fecha_observacion: this.hasta,
    fuente: '',
    observaciones: ''
  };

  nuevaActividad: any = {
    titulo: '',
    descripcion: '',
    categoria: 'Marketing',
    fecha_inicio: `${this.hasta}T09:00`,
    fecha_fin: '',
    responsable: '',
    estado: 'pendiente',
    porcentaje_cumplimiento: 0,
    observaciones: ''
  };

  ngOnInit(): void {
    this.cargarTodo();
  }

  // =====================================================
  // CARGA GENERAL
  // =====================================================

  cargarTodo(): void {
    this.cargando = true;
    this.error = '';

    forkJoin({
      ventas: this.api.ventas(this.desde, this.hasta),
      clientes: this.api.clientes(this.desde, this.hasta),
      satisfaccion: this.api.satisfaccion(this.desde, this.hasta),
      campanas: this.api.campanas(),
      competencia: this.api.competencia(),
      calendario: this.api.calendario()
    })
      .pipe(finalize(() => this.cargando = false))
      .subscribe({
        next: r => {
          this.ventasData = r.ventas;
          this.clientesData = r.clientes;
          this.satisfaccionData = r.satisfaccion;
          this.campanas = r.campanas.campanas ?? [];
          this.competencia = r.competencia.registros ?? [];
          this.actividades = r.calendario.actividades ?? [];
        },
        error: e => this.mostrarError(e)
      });
  }

  private recargarCampanas(): void {
    this.api.campanas().subscribe({
      next: r => this.campanas = r.campanas ?? [],
      error: e => this.mostrarError(e)
    });
  }

  private recargarCompetencia(): void {
    this.api.competencia().subscribe({
      next: r => this.competencia = r.registros ?? [],
      error: e => this.mostrarError(e)
    });
  }

  private recargarActividades(): void {
    this.api.calendario().subscribe({
      next: r => this.actividades = r.actividades ?? [],
      error: e => this.mostrarError(e)
    });
  }

  cambiarPeriodo(): void {
    if (!this.desde || !this.hasta || this.desde > this.hasta) {
      this.error = 'Selecciona un periodo válido.';
      return;
    }

    this.cargarTodo();
  }

  cambiarPestana(nombre: string): void {
    this.pestana = nombre;
    this.mensaje = '';
    this.error = '';
  }

  // =====================================================
  // MARKETING: CREAR CAMPAÑA
  // =====================================================

  crearCampana(): void {
    this.mensaje = '';
    this.error = '';

    this.api.crearCampana(this.nuevaCampana).subscribe({
      next: () => {
        this.mensaje = 'Campaña registrada correctamente.';

        this.nuevaCampana = {
          nombre: '',
          canal: 'meta_ads',
          descripcion: '',
          fecha_inicio: this.desde,
          fecha_fin: '',
          presupuesto: 0
        };

        this.recargarCampanas();
      },
      error: e => this.mostrarError(e)
    });
  }

  // =====================================================
  // MARKETING: EDITAR, DESACTIVAR Y REACTIVAR CAMPAÑAS
  // =====================================================

  iniciarEdicionCampana(c: any): void {
    this.mensaje = '';
    this.error = '';

    this.campanaEditandoId = Number(c.id_campana);

    this.campanaEditada = {
      nombre: c.nombre || '',
      canal: c.canal || 'meta_ads',
      descripcion: c.descripcion || '',
      fecha_inicio: this.fechaClave(c.fecha_inicio),
      fecha_fin: this.fechaClave(c.fecha_fin),
      presupuesto: Number(c.presupuesto || 0),
      activa: Number(c.activa ?? 1)
    };
  }

  cancelarEdicionCampana(): void {
    this.campanaEditandoId = null;

    this.campanaEditada = {
      nombre: '',
      canal: 'meta_ads',
      descripcion: '',
      fecha_inicio: '',
      fecha_fin: '',
      presupuesto: 0,
      activa: 1
    };
  }

  guardarEdicionCampana(): void {
    if (this.campanaEditandoId === null) return;

    this.mensaje = '';
    this.error = '';

    const nombre = String(this.campanaEditada.nombre || '').trim();
    const presupuesto = Number(this.campanaEditada.presupuesto);

    if (nombre.length < 3) {
      this.error = 'El nombre debe tener al menos 3 caracteres.';
      return;
    }

    if (!Number.isFinite(presupuesto) || presupuesto < 0) {
      this.error = 'El presupuesto no es válido.';
      return;
    }

    const datos = {
      nombre,
      canal: this.campanaEditada.canal,
      descripcion: this.campanaEditada.descripcion || '',
      fecha_inicio: this.campanaEditada.fecha_inicio || '',
      fecha_fin: this.campanaEditada.fecha_fin || '',
      presupuesto,
      activa: Number(this.campanaEditada.activa) === 1
    };

    this.api.editarCampana(this.campanaEditandoId, datos).subscribe({
      next: () => {
        this.mensaje = 'Campaña actualizada correctamente.';
        this.cancelarEdicionCampana();
        this.recargarCampanas();
      },
      error: e => this.mostrarError(e)
    });
  }

  eliminarCampana(id: number): void {
    const confirmar = confirm(
      '¿Deseas desactivar esta campaña? Sus gastos y resultados se conservarán.'
    );

    if (!confirmar) return;

    this.mensaje = '';
    this.error = '';

    this.api.eliminarCampana(id).subscribe({
      next: () => {
        this.mensaje = 'Campaña desactivada. Su historial se conservó.';
        this.recargarCampanas();
      },
      error: e => this.mostrarError(e)
    });
  }

  reactivarCampana(c: any): void {
    const datos = {
      nombre: c.nombre,
      canal: c.canal,
      descripcion: c.descripcion || '',
      fecha_inicio: this.fechaClave(c.fecha_inicio),
      fecha_fin: this.fechaClave(c.fecha_fin),
      presupuesto: Number(c.presupuesto || 0),
      activa: true
    };

    this.api.editarCampana(Number(c.id_campana), datos).subscribe({
      next: () => {
        this.mensaje = 'Campaña reactivada correctamente.';
        this.recargarCampanas();
      },
      error: e => this.mostrarError(e)
    });
  }

  // =====================================================
  // MARKETING: GASTOS
  // =====================================================

  crearGasto(): void {
    this.mensaje = '';
    this.error = '';

    if (!this.nuevoGasto.id_campana) {
      this.error = 'Selecciona una campaña.';
      return;
    }

    const campana = this.campanas.find(
      c => Number(c.id_campana) === Number(this.nuevoGasto.id_campana)
    );

    if (!campana || Number(campana.activa) !== 1) {
      this.error = 'Selecciona una campaña activa.';
      return;
    }

    this.api.crearGastoCampana(
      Number(this.nuevoGasto.id_campana),
      this.nuevoGasto
    ).subscribe({
      next: () => {
        this.mensaje = 'Gasto asociado a la campaña.';
        this.nuevoGasto.concepto = '';
        this.nuevoGasto.monto = 0;
        this.recargarCampanas();
      },
      error: e => this.mostrarError(e)
    });
  }

  // =====================================================
  // COMPETENCIA: CREAR
  // =====================================================

  crearCompetencia(): void {
    this.mensaje = '';
    this.error = '';

    this.api.crearCompetencia(this.nuevoCompetidor).subscribe({
      next: () => {
        this.mensaje = 'Precio de competencia registrado.';

        this.nuevoCompetidor = {
          competidor: '',
          producto_comparable: '',
          precio: 0,
          cantidad_kg: 1,
          fecha_observacion: this.hasta,
          fuente: '',
          observaciones: ''
        };

        this.recargarCompetencia();
      },
      error: e => this.mostrarError(e)
    });
  }

  // =====================================================
  // COMPETENCIA: EDITAR
  // =====================================================

  iniciarEdicionCompetencia(c: any): void {
    this.mensaje = '';
    this.error = '';

    this.competenciaEditandoId = Number(c.id_registro);

    this.competenciaEditada = {
      competidor: c.competidor || '',
      producto_comparable: c.producto_comparable || '',
      precio: Number(c.precio || 0),
      cantidad_kg: Number(c.cantidad_kg || 1),
      fecha_observacion: this.fechaClave(c.fecha_observacion),
      fuente: c.fuente || '',
      observaciones: c.observaciones || ''
    };
  }

  cancelarEdicionCompetencia(): void {
    this.competenciaEditandoId = null;

    this.competenciaEditada = {
      competidor: '',
      producto_comparable: '',
      precio: 0,
      cantidad_kg: 1,
      fecha_observacion: '',
      fuente: '',
      observaciones: ''
    };
  }

  guardarEdicionCompetencia(): void {
    if (this.competenciaEditandoId === null) return;

    this.mensaje = '';
    this.error = '';

    const datos = {
      competidor: String(this.competenciaEditada.competidor || '').trim(),
      producto_comparable: String(
        this.competenciaEditada.producto_comparable || ''
      ).trim(),
      precio: Number(this.competenciaEditada.precio),
      cantidad_kg: Number(this.competenciaEditada.cantidad_kg),
      fecha_observacion: this.competenciaEditada.fecha_observacion,
      fuente: this.competenciaEditada.fuente || '',
      observaciones: this.competenciaEditada.observaciones || ''
    };

    if (datos.competidor.length < 2 || datos.producto_comparable.length < 2) {
      this.error = 'Escribe el competidor y el producto comparable.';
      return;
    }

    if (!Number.isFinite(datos.precio) || datos.precio < 0) {
      this.error = 'El precio no es válido.';
      return;
    }

    if (!Number.isFinite(datos.cantidad_kg) || datos.cantidad_kg <= 0) {
      this.error = 'La cantidad en kg debe ser mayor que cero.';
      return;
    }

    if (!datos.fecha_observacion) {
      this.error = 'Selecciona la fecha de observación.';
      return;
    }

    this.api.editarCompetencia(this.competenciaEditandoId, datos).subscribe({
      next: () => {
        this.mensaje = 'Registro de competencia actualizado.';
        this.cancelarEdicionCompetencia();
        this.recargarCompetencia();
      },
      error: e => this.mostrarError(e)
    });
  }

  eliminarCompetencia(id: number): void {
    if (!confirm('¿Eliminar este registro de competencia?')) return;

    this.api.eliminarCompetencia(id).subscribe({
      next: () => {
        this.mensaje = 'Registro eliminado.';
        this.recargarCompetencia();
      },
      error: e => this.mostrarError(e)
    });
  }

  precioPorKg(registro: any): number {
    return Number(
      registro.precio_por_kg ??
      (Number(registro.cantidad_kg) > 0
        ? Number(registro.precio) / Number(registro.cantidad_kg)
        : 0)
    );
  }

  // =====================================================
  // CALENDARIO: CREAR, EDITAR Y ELIMINAR
  // =====================================================

  crearActividad(): void {
    this.mensaje = '';
    this.error = '';

    if (!this.nuevaActividad.titulo?.trim()) {
      this.error = 'Escribe el título de la actividad.';
      return;
    }

    if (!this.nuevaActividad.fecha_inicio) {
      this.error = 'Selecciona la fecha de inicio.';
      return;
    }

    const datos = {
      ...this.nuevaActividad,
      titulo: this.nuevaActividad.titulo.trim(),
      responsable: this.nuevaActividad.responsable?.trim() || '',
      fecha_inicio: this.fechaLocal(this.nuevaActividad.fecha_inicio),
      fecha_fin: this.nuevaActividad.fecha_fin
        ? this.fechaLocal(this.nuevaActividad.fecha_fin)
        : ''
    };

    this.api.crearActividad(datos).subscribe({
      next: () => {
        this.mensaje = 'Actividad agregada al calendario.';

        const fechaCreada = this.nuevaActividad.fecha_inicio;

        this.nuevaActividad = {
          titulo: '',
          descripcion: '',
          categoria: 'Marketing',
          fecha_inicio: `${this.hasta}T09:00`,
          fecha_fin: '',
          responsable: '',
          estado: 'pendiente',
          porcentaje_cumplimiento: 0,
          observaciones: ''
        };

        this.mostrarFormularioActividad = false;
        this.fechaSeleccionada = fechaCreada.substring(0, 10);

        const partes = this.fechaSeleccionada.split('-').map(Number);

        this.mesCalendario = new Date(
          partes[0],
          partes[1] - 1,
          1
        );

        this.recargarActividades();
      },
      error: e => this.mostrarError(e)
    });
  }

  actualizarActividad(a: any): void {
    this.mensaje = '';
    this.error = '';

    const porcentaje = Number(a.porcentaje_cumplimiento);

    if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) {
      this.error = 'El cumplimiento debe estar entre 0 y 100.';
      return;
    }

    const datos = {
      titulo: a.titulo,
      descripcion: a.descripcion,
      categoria: a.categoria,
      fecha_inicio: this.fechaLocal(a.fecha_inicio),
      fecha_fin: a.fecha_fin ? this.fechaLocal(a.fecha_fin) : '',
      responsable: a.responsable?.trim() || '',
      estado: a.estado,
      porcentaje_cumplimiento: porcentaje,
      observaciones: a.observaciones
    };

    this.api.editarActividad(a.id_actividad, datos).subscribe({
      next: () => {
        this.mensaje = 'Actividad actualizada correctamente.';
        this.recargarActividades();
      },
      error: e => this.mostrarError(e)
    });
  }

  eliminarActividad(id: number): void {
    if (!confirm('¿Eliminar esta actividad?')) return;

    this.api.eliminarActividad(id).subscribe({
      next: () => {
        this.mensaje = 'Actividad eliminada correctamente.';
        this.recargarActividades();
      },
      error: e => this.mostrarError(e)
    });
  }

  // =====================================================
  // CALENDARIO: NAVEGACIÓN Y DÍAS
  // =====================================================

  get nombreMesCalendario(): string {
    return this.mesCalendario.toLocaleDateString('es-MX', {
      month: 'long',
      year: 'numeric'
    });
  }

  get fechaSeleccionadaTexto(): string {
    const partes = this.fechaSeleccionada.split('-').map(Number);

    if (partes.length !== 3 || partes.some(n => !n)) return '';

    const fecha = new Date(partes[0], partes[1] - 1, partes[2]);

    return fecha.toLocaleDateString('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  get diasCalendario(): any[] {
    const anio = this.mesCalendario.getFullYear();
    const mes = this.mesCalendario.getMonth();

    const primerDia = new Date(anio, mes, 1);
    const ultimoDia = new Date(anio, mes + 1, 0);

    const desplazamiento = (primerDia.getDay() + 6) % 7;

    const totalCeldas = Math.ceil(
      (desplazamiento + ultimoDia.getDate()) / 7
    ) * 7;

    const resultado: any[] = [];

    for (let i = 0; i < totalCeldas; i++) {
      const fecha = new Date(anio, mes, i - desplazamiento + 1);
      const clave = this.fechaActualLocal(fecha);

      const actividadesDia = this.actividades.filter(
        a => this.fechaClave(a.fecha_inicio) === clave
      );

      resultado.push({
        fecha,
        clave,
        numero: fecha.getDate(),
        esMesActual: fecha.getMonth() === mes,
        esHoy: clave === this.fechaActualLocal(new Date()),
        esSeleccionado: clave === this.fechaSeleccionada,
        actividades: actividadesDia
      });
    }

    return resultado;
  }

  get actividadesDelDia(): any[] {
    return this.actividades
      .filter(a => this.fechaClave(a.fecha_inicio) === this.fechaSeleccionada)
      .sort((a, b) =>
        this.horaActividad(a.fecha_inicio).localeCompare(
          this.horaActividad(b.fecha_inicio)
        )
      );
  }

  get actividadesDelMes(): any[] {
    const anio = this.mesCalendario.getFullYear();
    const mes = this.mesCalendario.getMonth();

    return this.actividades
      .filter(a => {
        const fecha = this.fechaClave(a.fecha_inicio);
        if (!fecha) return false;

        const partes = fecha.split('-').map(Number);
        return partes[0] === anio && partes[1] === mes + 1;
      })
      .sort((a, b) =>
        this.fechaClave(a.fecha_inicio).localeCompare(
          this.fechaClave(b.fecha_inicio)
        ) ||
        this.horaActividad(a.fecha_inicio).localeCompare(
          this.horaActividad(b.fecha_inicio)
        )
      );
  }

  mesAnterior(): void {
    this.mesCalendario = new Date(
      this.mesCalendario.getFullYear(),
      this.mesCalendario.getMonth() - 1,
      1
    );

    this.seleccionarPrimerDiaDelMes();
  }

  mesSiguiente(): void {
    this.mesCalendario = new Date(
      this.mesCalendario.getFullYear(),
      this.mesCalendario.getMonth() + 1,
      1
    );

    this.seleccionarPrimerDiaDelMes();
  }

  irAMesActual(): void {
    const hoy = new Date();

    this.mesCalendario = new Date(
      hoy.getFullYear(),
      hoy.getMonth(),
      1
    );

    this.fechaSeleccionada = this.fechaActualLocal(hoy);
  }

  seleccionarDia(fecha: Date | null): void {
    if (!fecha) return;
    this.fechaSeleccionada = this.fechaActualLocal(fecha);
  }

  seleccionarFechaDeActividad(a: any): void {
    const clave = this.fechaClave(a.fecha_inicio);
    if (!clave) return;

    this.fechaSeleccionada = clave;

    const partes = clave.split('-').map(Number);

    this.mesCalendario = new Date(
      partes[0],
      partes[1] - 1,
      1
    );
  }

  private seleccionarPrimerDiaDelMes(): void {
    this.fechaSeleccionada = this.fechaActualLocal(
      new Date(
        this.mesCalendario.getFullYear(),
        this.mesCalendario.getMonth(),
        1
      )
    );
  }

  // =====================================================
  // PRESENTACIÓN DEL CALENDARIO
  // =====================================================

  claseEstado(estado: string): string {
    switch (estado) {
      case 'pendiente': return 'bg-amber-100 text-amber-800';
      case 'en_proceso': return 'bg-blue-100 text-blue-800';
      case 'completada': return 'bg-green-100 text-green-800';
      case 'cancelada': return 'bg-stone-200 text-stone-700';
      default: return 'bg-stone-100 text-stone-700';
    }
  }

  puntoEstado(estado: string): string {
    switch (estado) {
      case 'pendiente': return 'bg-amber-500';
      case 'en_proceso': return 'bg-blue-500';
      case 'completada': return 'bg-green-500';
      case 'cancelada': return 'bg-stone-400';
      default: return 'bg-stone-400';
    }
  }

  textoEstado(estado: string): string {
    switch (estado) {
      case 'pendiente': return 'Pendiente';
      case 'en_proceso': return 'En proceso';
      case 'completada': return 'Completada';
      case 'cancelada': return 'Cancelada';
      default: return estado || 'Sin estado';
    }
  }

  porcentajeSeguro(valor: any): number {
    const numero = Number(valor ?? 0);
    if (!Number.isFinite(numero)) return 0;
    return Math.max(0, Math.min(100, numero));
  }

  horaActividad(valor: string | Date | null | undefined): string {
    if (!valor) return '';

    if (valor instanceof Date) {
      return `${String(valor.getHours()).padStart(2, '0')}:${String(
        valor.getMinutes()
      ).padStart(2, '0')}`;
    }

    const coincidencia = String(valor).match(/[T ](\d{2}:\d{2})/);
    return coincidencia ? coincidencia[1] : '';
  }

  numeroDia(valor: string | Date): string {
    const clave = this.fechaClave(valor);
    return clave ? clave.split('-')[2] : '';
  }

  abreviaturaMes(valor: string | Date): string {
    const clave = this.fechaClave(valor);
    if (!clave) return '';

    const partes = clave.split('-').map(Number);
    const fecha = new Date(partes[0], partes[1] - 1, partes[2]);

    return fecha.toLocaleDateString('es-MX', {
      month: 'short'
    }).replace('.', '');
  }

  // =====================================================
  // FECHAS
  // =====================================================

  formatearFecha(valor: string | Date | null | undefined): string {
    if (!valor) return '';

    const clave = this.fechaClave(valor);
    if (!clave) return String(valor);

    const [anio, mes, dia] = clave.split('-');
    return `${dia}/${mes}/${anio}`;
  }

  formatearFechaHora(valor: string | Date | null | undefined): string {
    if (!valor) return '';
    return `${this.formatearFecha(valor)} ${this.horaActividad(valor)}`;
  }

  private fechaClave(valor: string | Date | null | undefined): string {
    if (!valor) return '';

    if (valor instanceof Date) {
      return this.fechaActualLocal(valor);
    }

    const texto = String(valor).trim();

    // Formatos ISO y MySQL.
    const iso = texto.match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];

    // Compatibilidad con fechas serializadas por Flask.
    const fecha = new Date(texto);

    if (!Number.isNaN(fecha.getTime())) {
      return this.fechaActualLocal(fecha);
    }

    return '';
  }

  private fechaActualLocal(fecha: Date): string {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');

    return `${anio}-${mes}-${dia}`;
  }

  private fechaLocal(valor: string | Date): string {
    if (!valor) return '';

    if (valor instanceof Date) {
      const fecha = this.fechaActualLocal(valor);
      const hora = String(valor.getHours()).padStart(2, '0');
      const minuto = String(valor.getMinutes()).padStart(2, '0');
      return `${fecha} ${hora}:${minuto}:00`;
    }

    const texto = String(valor).trim().replace('T', ' ');
    return texto.length === 16 ? `${texto}:00` : texto;
  }

  // =====================================================
  // ERRORES
  // =====================================================

  private mostrarError(e: any): void {
    this.error =
      e?.error?.mensaje ||
      e?.error?.message ||
      'No se pudo completar la operación.';
  }
}