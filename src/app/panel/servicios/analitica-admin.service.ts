import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class AnaliticaAdminService {
  private http = inject(HttpClient);
  private api = `${environment.apiUrl}/api/admin`;

  private params(
    datos: Record<string, string | number | undefined>
  ): HttpParams {
    let params = new HttpParams();

    for (const [clave, valor] of Object.entries(datos)) {
      if (valor !== undefined && valor !== '') {
        params = params.set(clave, valor);
      }
    }

    return params;
  }

  ventas(desde: string, hasta: string): Observable<any> {
    return this.http.get(`${this.api}/analitica/ventas`, {
      params: this.params({ desde, hasta })
    });
  }

  clientes(desde: string, hasta: string): Observable<any> {
    return this.http.get(`${this.api}/analitica/clientes`, {
      params: this.params({ desde, hasta })
    });
  }

  satisfaccion(desde: string, hasta: string): Observable<any> {
    return this.http.get(`${this.api}/analitica/satisfaccion`, {
      params: this.params({ desde, hasta })
    });
  }

  // CAMPAÑAS

  campanas(): Observable<any> {
    return this.http.get(`${this.api}/campanas`);
  }

  crearCampana(datos: any): Observable<any> {
    return this.http.post(`${this.api}/campanas`, datos);
  }

  editarCampana(id: number, datos: any): Observable<any> {
    return this.http.put(`${this.api}/campanas/${id}`, datos);
  }

  eliminarCampana(id: number): Observable<any> {
    return this.http.delete(`${this.api}/campanas/${id}`);
  }

  crearGastoCampana(id: number, datos: any): Observable<any> {
    return this.http.post(`${this.api}/campanas/${id}/gastos`, datos);
  }

  // COMPETENCIA

  competencia(): Observable<any> {
    return this.http.get(`${this.api}/competencia`);
  }

  crearCompetencia(datos: any): Observable<any> {
    return this.http.post(`${this.api}/competencia`, datos);
  }

  editarCompetencia(id: number, datos: any): Observable<any> {
    return this.http.put(`${this.api}/competencia/${id}`, datos);
  }

  eliminarCompetencia(id: number): Observable<any> {
    return this.http.delete(`${this.api}/competencia/${id}`);
  }

  // CALENDARIO

  calendario(): Observable<any> {
    return this.http.get(`${this.api}/calendario`);
  }

  crearActividad(datos: any): Observable<any> {
    return this.http.post(`${this.api}/calendario`, datos);
  }

  editarActividad(id: number, datos: any): Observable<any> {
    return this.http.put(`${this.api}/calendario/${id}`, datos);
  }

  eliminarActividad(id: number): Observable<any> {
    return this.http.delete(`${this.api}/calendario/${id}`);
  }
}