import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { AdminService } from '../../../servicios/admin.service';
import { AvisosService } from '../../../servicios/avisos.service';
import {
  Compra,
  Insumo,
  Merma,
  Produccion,
  ProductoAdmin,
  Receta
} from '../../../interfaces/admin';
import { environment } from '../../../../environments/environment';

type Pestana = 'stock' | 'compras' | 'produccion' | 'mermas';

@Component({
  selector: 'app-inventario',
  imports: [CurrencyPipe, DecimalPipe, FormsModule],
  templateUrl: './inventario.html'
})
export class Inventario implements OnInit {
  private admin = inject(AdminService);
  private avisos = inject(AvisosService);

  pestana = signal<Pestana>('stock');

  insumos = signal<Insumo[]>([]);
  terminado = signal<any[]>([]);
  compras = signal<Compra[]>([]);
  recetas = signal<Receta[]>([]);
  producciones = signal<Produccion[]>([]);
  mermas = signal<Merma[]>([]);
  productos = signal<ProductoAdmin[]>([]);
  categorias = signal<{ id_categoria: number; nombre: string }[]>([]);

  costoMermas = signal(0);

  filtroStock = signal<'todos' | 'optimo' | 'por_surtir'>('todos');
  buscarInsumo = signal('');
  buscarReceta = signal('');

  guardandoReceta = signal(false);
  creandoInsumoReceta = signal(false);

  insumoEditado = signal<any>(null);
  recetaEditada = signal<any>(null);

  cantidades: Record<number, number> = {};

  nuevoInsumo = {
    nombre: '',
    unidad: 'kg',
    stock_minimo: 0,
    costo_unitario: null as number | null
  };

  nuevoInsumoReceta = {
    nombre: '',
    unidad: 'kg',
    stock_minimo: 0,
    costo_unitario: null as number | null
  };

  compra = {
    id_insumo: 0,
    cantidad: null as number | null,
    costo_total: null as number | null,
    proveedor: ''
  };

  produccion = {
    id_receta: 0,
    num_lotes: 1,
    notas: ''
  };

  merma = {
    tipo: 'insumo' as 'insumo' | 'producto',
    id: 0,
    cantidad: null as number | null,
    motivo: ''
  };

  // La receta nueva crea su propio producto terminado.
  nuevaReceta = {
    producto: {
      id_categoria: null as number | null,
      nombre: '',
      descripcion: '',
      presentacion: '',
      kg_por_unidad: 0.25
    },
    nombre: '',
    rendimiento: 20,
    costo_lote: 0,
    insumos: [
      { id_insumo: 0, cantidad: 0 }
    ] as { id_insumo: number; cantidad: number }[]
  };

  insumosFiltrados = computed(() => {
    const texto = this.buscarInsumo().trim().toLowerCase();

    return this.insumos().filter(i => {
      const coincideEstado =
        this.filtroStock() === 'todos' ||
        i.estado === this.filtroStock();

      const coincideTexto =
        !texto || i.nombre.toLowerCase().includes(texto);

      return coincideEstado && coincideTexto;
    });
  });

  porSurtir = computed(() =>
    this.insumos().filter(i => i.estado === 'por_surtir').length
  );

  recetasFiltradas = computed(() => {
    const texto = this.buscarReceta().trim().toLowerCase();

    if (!texto) return this.recetas();

    return this.recetas().filter(r =>
      r.nombre.toLowerCase().includes(texto) ||
      r.producto.toLowerCase().includes(texto) ||
      (r.categoria ?? '').toLowerCase().includes(texto)
    );
  });

  recetaElegida(): Receta | null {
    return this.recetas().find(
      r => Number(r.id_receta) === Number(this.produccion.id_receta)
    ) ?? null;
  }

  costoCalculadoReceta(): number {
    return this.nuevaReceta.insumos.reduce((total, fila) => {
      const insumo = this.insumos().find(
        i => i.id_insumo === Number(fila.id_insumo)
      );

      if (!insumo || insumo.costo_unitario === null) return total;

      return total +
        Number(insumo.costo_unitario) * Number(fila.cantidad || 0);
    }, 0);
  }

  hayInsumosSinCosto(): boolean {
    return this.nuevaReceta.insumos.some(fila => {
      if (!fila.id_insumo || !fila.cantidad) return false;

      const insumo = this.insumos().find(
        i => i.id_insumo === Number(fila.id_insumo)
      );

      return !insumo || insumo.costo_unitario === null;
    });
  }

  totalUnidadesLote(): number {
    return Number(this.nuevaReceta.rendimiento || 0);
  }

  kgTotalesLote(): number {
    return Number(this.nuevaReceta.producto.kg_por_unidad || 0) *
      Number(this.nuevaReceta.rendimiento || 0);
  }

  ngOnInit(): void {
    this.cargarTodo();
  }

  cargarTodo(): void {
    this.admin.insumos().subscribe({
      next: r => this.insumos.set(r.insumos ?? []),
      error: () => this.avisos.error('No se pudieron cargar los insumos')
    });

    this.admin.productoTerminado().subscribe({
      next: r => this.terminado.set(r.productos ?? [])
    });

    this.admin.compras().subscribe({
      next: r => this.compras.set(r.compras ?? [])
    });

    this.admin.recetas().subscribe({
      next: r => this.recetas.set(r.recetas ?? [])
    });

    this.admin.producciones().subscribe({
      next: r => this.producciones.set(r.producciones ?? [])
    });

    this.admin.mermas().subscribe({
      next: r => {
        this.mermas.set(r.mermas ?? []);
        this.costoMermas.set(r.costo_total_estimado ?? 0);
      }
    });

    this.admin.productos().subscribe({
      next: r => this.productos.set(
        (r.productos ?? []).filter(p => !p.es_paquete)
      )
    });

    this.admin.categorias().subscribe({
      next: r => this.categorias.set(r.categorias ?? [])
    });
  }

  private resultado(
    mensaje = 'Guardado',
    despues?: () => void
  ) {
    return {
      next: (r: { mensaje?: string }) => {
        this.avisos.mostrar(r.mensaje ?? mensaje);
        despues?.();
        this.cargarTodo();
      },
      error: (err: { error?: { mensaje?: string } }) => {
        this.avisos.error(
          err.error?.mensaje || 'No se pudo guardar'
        );
      }
    };
  }

  nivel(existencia: number, minimo: number): number {
    if (!minimo) return 100;

    return Math.min(
      100,
      Math.round((existencia / (minimo * 2)) * 100)
    );
  }

  imagenProducto(url?: string | null): string {
    if (!url) return '';

    if (/^https?:\/\//i.test(url)) return url;

    const base = String(environment.apiUrl)
      .replace(/\/api\/?$/, '')
      .replace(/\/$/, '');

    return `${base}${url.startsWith('/') ? url : `/${url}`}`;
  }

  // ================================================================
  // INSUMOS
  // ================================================================

  editarInsumo(i: Insumo): void {
    this.insumoEditado.set({
      id_insumo: i.id_insumo,
      nombre: i.nombre,
      unidad: i.unidad,
      stock_minimo: i.stock_minimo,
      costo_unitario: i.costo_unitario,
      activo: true
    });
  }

  guardarInsumo(): void {
    const i = this.insumoEditado();

    if (!i) return;

    this.admin.editarInsumo(i.id_insumo, {
      nombre: i.nombre,
      stock_minimo: Number(i.stock_minimo),
      costo_unitario:
        i.costo_unitario === null || i.costo_unitario === ''
          ? null
          : Number(i.costo_unitario),
      activo: i.activo
    } as any).subscribe(
      this.resultado(
        'Insumo actualizado',
        () => this.insumoEditado.set(null)
      )
    );
  }

  crearInsumo(): void {
    if (!this.nuevoInsumo.nombre.trim()) {
      this.avisos.error('Escribe el nombre del insumo');
      return;
    }

    this.admin.crearInsumo(this.nuevoInsumo as Partial<Insumo>)
      .subscribe(this.resultado('Insumo agregado'));

    this.nuevoInsumo = {
      nombre: '',
      unidad: 'kg',
      stock_minimo: 0,
      costo_unitario: null
    };
  }

  // Crear insumo sin salir del formulario de receta.
  crearInsumoDesdeReceta(): void {
    const nombre = this.nuevoInsumoReceta.nombre.trim();

    if (nombre.length < 3) {
      this.avisos.error('El nombre del insumo debe tener al menos 3 caracteres');
      return;
    }

    this.creandoInsumoReceta.set(true);

    this.admin.crearInsumo({
      ...this.nuevoInsumoReceta,
      nombre
    } as Partial<Insumo>).subscribe({
      next: r => {
        this.admin.insumos().subscribe({
          next: respuesta => {
            const lista = respuesta.insumos ?? [];
            this.insumos.set(lista);

            const creado = lista.find(
              i => i.nombre.toLowerCase() === nombre.toLowerCase()
            );

            if (creado) {
              const filaVacia = this.nuevaReceta.insumos.find(
                i => !i.id_insumo
              );

              if (filaVacia) {
                filaVacia.id_insumo = creado.id_insumo;
              } else {
                this.nuevaReceta.insumos.push({
                  id_insumo: creado.id_insumo,
                  cantidad: 0
                });
              }
            }

            this.avisos.mostrar(
              r.mensaje || 'Insumo creado. Registra una compra para tener existencia.'
            );

            this.nuevoInsumoReceta = {
              nombre: '',
              unidad: 'kg',
              stock_minimo: 0,
              costo_unitario: null
            };

            this.creandoInsumoReceta.set(false);
          },
          error: () => {
            this.creandoInsumoReceta.set(false);
            this.avisos.error('El insumo se creó, pero no se pudo actualizar la lista');
          }
        });
      },
      error: err => {
        this.creandoInsumoReceta.set(false);
        this.avisos.error(
          err.error?.mensaje || 'No se pudo crear el insumo'
        );
      }
    });
  }

  // ================================================================
  // PRODUCTO TERMINADO
  // ================================================================

  reabastecer(p: any): void {
    const cantidad = Number(this.cantidades[p.id_producto]);

    if (!cantidad || cantidad <= 0) {
      this.avisos.error('Escribe la cantidad a sumar');
      return;
    }

    this.admin.reabastecer(p.id_producto, cantidad)
      .subscribe(
        this.resultado(
          `+${cantidad} a ${p.nombre}`,
          () => this.cantidades[p.id_producto] = 0
        )
      );
  }

  ajustar(p: any): void {
    const valor = prompt(
      `Conteo físico de ${p.nombre} (existencia actual: ${p.existencia}):`,
      String(p.existencia)
    );

    if (
      valor === null ||
      valor.trim() === '' ||
      isNaN(Number(valor))
    ) return;

    this.admin.ajustarExistencia(
      p.id_producto,
      Number(valor)
    ).subscribe(this.resultado('Existencia ajustada'));
  }

  // ================================================================
  // COMPRAS Y PRODUCCIÓN
  // ================================================================

  registrarCompra(): void {
    this.admin.registrarCompra({
      ...this.compra,
      cantidad: Number(this.compra.cantidad),
      costo_total: Number(this.compra.costo_total)
    }).subscribe(this.resultado());

    this.compra = {
      id_insumo: this.compra.id_insumo,
      cantidad: null,
      costo_total: null,
      proveedor: ''
    };
  }

  registrarProduccion(): void {
    if (!this.produccion.id_receta || this.produccion.num_lotes <= 0) {
      this.avisos.error('Selecciona una receta y un número de lotes válido');
      return;
    }

    this.admin.registrarProduccion({
      id_receta: Number(this.produccion.id_receta),
      num_lotes: Number(this.produccion.num_lotes),
      notas: this.produccion.notas
    }).subscribe(
      this.resultado(
        'Producción registrada',
        () => {
          this.produccion = {
            id_receta: 0,
            num_lotes: 1,
            notas: ''
          };
        }
      )
    );
  }

  agregarInsumoNuevaReceta(): void {
    const usados = new Set(
      this.nuevaReceta.insumos.map(i => Number(i.id_insumo))
    );

    const libre = this.insumos().find(
      i => !usados.has(i.id_insumo)
    ) ?? this.insumos()[0];

    this.nuevaReceta.insumos.push({
      id_insumo: libre?.id_insumo ?? 0,
      cantidad: 0
    });
  }

  quitarInsumoNuevaReceta(indice: number): void {
    if (this.nuevaReceta.insumos.length <= 1) {
      this.avisos.error('La receta necesita al menos un insumo');
      return;
    }

    this.nuevaReceta.insumos.splice(indice, 1);
  }

  crearReceta(): void {
    const producto = this.nuevaReceta.producto;

    const insumosValidos = this.nuevaReceta.insumos
      .filter(i =>
        Number(i.id_insumo) > 0 &&
        Number(i.cantidad) > 0
      )
      .map(i => ({
        id_insumo: Number(i.id_insumo),
        cantidad: Number(i.cantidad)
      }));

    if (
      !producto.nombre.trim() ||
      !producto.presentacion.trim() ||
      Number(producto.kg_por_unidad) <= 0 ||
      Number(this.nuevaReceta.rendimiento) <= 0 ||
      !this.nuevaReceta.nombre.trim() ||
      insumosValidos.length === 0
    ) {
      this.avisos.error(
        'Completa el producto, la presentación, el peso, el rendimiento y al menos un insumo con cantidad'
      );
      return;
    }

    const nombres = insumosValidos.map(i => i.id_insumo);

    if (new Set(nombres).size !== nombres.length) {
      this.avisos.error('No repitas el mismo insumo en la receta');
      return;
    }

    const costoCapturado = Number(this.nuevaReceta.costo_lote || 0);
    const costoCalculado = Number(this.costoCalculadoReceta());

    this.guardandoReceta.set(true);

    this.admin.crearReceta({
      producto: {
        id_categoria: producto.id_categoria
          ? Number(producto.id_categoria)
          : null,
        nombre: producto.nombre.trim(),
        descripcion: producto.descripcion.trim(),
        presentacion: producto.presentacion.trim(),
        kg_por_unidad: Number(producto.kg_por_unidad)
      },
      nombre: this.nuevaReceta.nombre.trim(),
      rendimiento: Number(this.nuevaReceta.rendimiento),
      costo_lote: costoCapturado > 0
        ? costoCapturado
        : costoCalculado,
      insumos: insumosValidos
    }).subscribe({
      next: r => {
        this.avisos.mostrar(
          r.mensaje || 'Producto y receta creados correctamente'
        );

        this.nuevaReceta = {
          producto: {
            id_categoria: null,
            nombre: '',
            descripcion: '',
            presentacion: '',
            kg_por_unidad: 0.25
          },
          nombre: '',
          rendimiento: 20,
          costo_lote: 0,
          insumos: [{ id_insumo: 0, cantidad: 0 }]
        };

        this.guardandoReceta.set(false);
        this.cargarTodo();
        this.cerrarFormularioNuevaReceta();
      },
      
      error: err => {
        this.guardandoReceta.set(false);
        this.avisos.error(
          err.error?.mensaje || 'No se pudo crear el producto y su receta'
        );
      }
    });
  }

  // ================================================================
  // EDICIÓN DE RECETAS EXISTENTES
  // ================================================================

  editarReceta(r: Receta): void {
    this.admin.receta(r.id_receta).subscribe({
      next: x => this.recetaEditada.set({
        ...x.receta,
        insumos: x.receta.insumos.map((i: any) => ({ ...i }))
      }),
      error: () => this.avisos.error('No se pudo cargar la receta')
    });
  }

  agregarInsumoReceta(): void {
    const receta = this.recetaEditada();

    if (!receta) return;

    const usados = new Set(
      receta.insumos.map((i: any) => Number(i.id_insumo))
    );

    const libre = this.insumos().find(
      i => !usados.has(i.id_insumo)
    );

    if (libre) {
      receta.insumos.push({
        id_insumo: libre.id_insumo,
        nombre: libre.nombre,
        unidad: libre.unidad,
        cantidad: 1
      });
    } else {
      this.avisos.error('No hay más insumos disponibles para agregar');
    }
  }

  guardarReceta(): void {
    const r = this.recetaEditada();

    if (!r) return;

    this.admin.editarReceta(r.id_receta, {
      nombre: r.nombre,
      rendimiento: Number(r.rendimiento),
      costo_lote: Number(r.costo_lote),
      insumos: r.insumos.map((i: any) => ({
        id_insumo: Number(i.id_insumo),
        cantidad: Number(i.cantidad)
      }))
    }).subscribe(
      this.resultado(
        'Receta actualizada',
        () => this.recetaEditada.set(null)
      )
    );
  }

  eliminarReceta(receta?: Receta): void {
    const objetivo = receta ?? this.recetaEditada();

    if (!objetivo) return;

    if (!confirm(
      `¿Eliminar la receta "${objetivo.nombre}" (${objetivo.producto})? Esta acción no se puede deshacer.`
    )) return;

    this.admin.eliminarReceta(objetivo.id_receta).subscribe(
      this.resultado('Receta eliminada', () => {
        if (this.recetaEditada()?.id_receta === objetivo.id_receta) {
          this.recetaEditada.set(null);
        }

        if (Number(this.produccion.id_receta) === objetivo.id_receta) {
          this.produccion.id_receta = 0;
        }
      })
    );
  }

  unidadInsumo(id: number): string {
    return this.insumos().find(
      i => i.id_insumo === Number(id)
    )?.unidad ?? '';
  }

  // ================================================================
  // MERMAS
  // ================================================================

  registrarMerma(): void {
    const cuerpo = this.merma.tipo === 'insumo'
      ? {
          id_insumo: this.merma.id,
          cantidad: Number(this.merma.cantidad),
          motivo: this.merma.motivo
        }
      : {
          id_producto: this.merma.id,
          cantidad: Number(this.merma.cantidad),
          motivo: this.merma.motivo
        };

    this.admin.registrarMerma(cuerpo)
      .subscribe(this.resultado());

    this.merma = {
      ...this.merma,
      cantidad: null,
      motivo: ''
    };
  }

  // ================================================================
  // ANULAR REGISTROS
  // ================================================================

  anular(
    tipo: 'compra' | 'produccion' | 'merma',
    id: number
  ): void {
    const textos = {
      compra: '¿Anular esta compra? Se restará del inventario lo que se había sumado.',
      produccion: '¿Anular esta producción? Se regresarán los insumos y se restará el producto terminado.',
      merma: '¿Anular esta merma? Se regresará la existencia.'
    };

    if (!confirm(textos[tipo])) return;

    const peticion =
      tipo === 'compra'
        ? this.admin.anularCompra(id)
        : tipo === 'produccion'
          ? this.admin.anularProduccion(id)
          : this.admin.anularMerma(id);

    peticion.subscribe(this.resultado('Registro anulado'));
  }

  mostrarFormularioNuevaReceta = false;

abrirFormularioNuevaReceta(): void {
  this.mostrarFormularioNuevaReceta = true;
}

cerrarFormularioNuevaReceta(): void {
  this.mostrarFormularioNuevaReceta = false;
}
}