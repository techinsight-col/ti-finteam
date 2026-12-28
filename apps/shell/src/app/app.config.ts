import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import {
  API_AUTH_HANDLER,
  API_BASE_URL,
  apiAuthInterceptor,
  apiErrorInterceptor,
} from '@finteam/http-client';
import { routes } from './app.routes';
import { AuthService } from './auth/auth.service';
import { PwaService } from './pwa/pwa.service';
import { getRuntimeConfig } from './remote-config';
import { FederationRemoteComponentLoader, REMOTE_COMPONENT_LOADER } from './remote-loader';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([apiAuthInterceptor, apiErrorInterceptor])),
    { provide: API_AUTH_HANDLER, useExisting: AuthService },
    provideAppInitializer(() => inject(AuthService).initialize()),
    provideAppInitializer(() => inject(PwaService).initialize()),
    {
      provide: API_BASE_URL,
      useFactory: () => getRuntimeConfig().apiBaseUrl,
    },
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
    ),
    {
      provide: REMOTE_COMPONENT_LOADER,
      useClass: FederationRemoteComponentLoader,
    },
  ],
};
