import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../environments/environment';

const API_LOCAL = 'http://localhost:5000';

export const credencialesInterceptor: HttpInterceptorFn = (req, next) => {
  const esApiLocal = req.url.startsWith(API_LOCAL);
  const esApiPublica = req.url.startsWith(environment.apiUrl);

  if (esApiLocal && environment.apiUrl !== API_LOCAL) {
    const url = req.url.replace(API_LOCAL, environment.apiUrl);

    return next(req.clone({
      url,
      withCredentials: true
    }));
  }

  if (esApiLocal || esApiPublica) {
    return next(req.clone({ withCredentials: true }));
  }

  return next(req);
};