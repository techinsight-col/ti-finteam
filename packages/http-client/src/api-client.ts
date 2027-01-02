import { HttpClient, type HttpInterceptorFn } from '@angular/common/http';
import { InjectionToken, Injectable, inject } from '@angular/core';
import {
  AcceptInvitationResponseSchema,
  CreateInvitationResponseSchema,
  HealthResponseSchema,
  InvitationSchema,
  MeResponseSchema,
  PublicInvitationSchema,
  RejectInvitationResponseSchema,
  TeamInvitationListResponseSchema,
  TeamListResponseSchema,
  TeamMemberListResponseSchema,
  TeamResponseSchema,
  UpdateMemberRoleResponseSchema,
  type AcceptInvitationResponse,
  type CreateInvitationResponse,
  type HealthResponse,
  type Invitation,
  type MeResponse,
  type PublicInvitation,
  type RejectInvitationResponse,
  type Team,
  type TeamInvitationListResponse,
  type TeamListResponse,
  type TeamMemberListResponse,
  type TeamRole,
  type UpdateMemberRoleResponse,
  type UpdateTeamRequest,
} from '@finteam/contracts';
import { type Observable, catchError, map, throwError, timeout } from 'rxjs';
import type { ZodType } from 'zod';
import { ApiError, normalizeApiError } from './api-error';

/** URL local de la API usada cuando el Shell no está desplegado. */
export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8787/api/v1';

/** Tiempo máximo de espera para cualquier petición del cliente. */
export const API_REQUEST_TIMEOUT_MS = 10_000;

/** URL base de la API, configurable por entorno desde el Shell. */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => DEFAULT_API_BASE_URL,
});

/**
 * Interceptor único de errores: añade timeout a cada petición y normaliza
 * fallos de red, HTTP y contrato en `ApiError`.
 */
export const apiErrorInterceptor: HttpInterceptorFn = (request, next) =>
  next(request).pipe(
    timeout(API_REQUEST_TIMEOUT_MS),
    catchError((error: unknown) => throwError(() => normalizeApiError(error))),
  );

/**
 * Cliente HTTP singleton del Shell. Los remotos lo consumen desde este paquete
 * compartido por Native Federation, reutilizando la misma instancia.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL).trim().replace(/\/+$/, '');

  get<T>(path: string, schema: ZodType<T>): Observable<T> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;

    return this.http.get<unknown>(url).pipe(
      map((payload) => this.parse(schema, payload)),
      catchError((error: unknown) => throwError(() => normalizeApiError(error))),
    );
  }

  post<T>(path: string, body: unknown, schema: ZodType<T>): Observable<T> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;

    return this.http.post<unknown>(url, body).pipe(
      map((payload) => this.parse(schema, payload)),
      catchError((error: unknown) => throwError(() => normalizeApiError(error))),
    );
  }

  patch<T>(path: string, body: unknown, schema: ZodType<T>): Observable<T> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;

    return this.http.patch<unknown>(url, body).pipe(
      map((payload) => this.parse(schema, payload)),
      catchError((error: unknown) => throwError(() => normalizeApiError(error))),
    );
  }

  delete<T>(path: string, schema: ZodType<T>): Observable<T> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;

    return this.http.delete<unknown>(url).pipe(
      map((payload) => this.parse(schema, payload)),
      catchError((error: unknown) => throwError(() => normalizeApiError(error))),
    );
  }

  /** Envía un DELETE que responde 204 sin cuerpo y completa al recibir la respuesta. */
  deleteVoid(path: string): Observable<void> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;

    return this.http.delete<void>(url).pipe(
      map(() => undefined),
      catchError((error: unknown) => throwError(() => normalizeApiError(error))),
    );
  }

  health(): Observable<HealthResponse> {
    return this.get('health', HealthResponseSchema);
  }

  me(): Observable<MeResponse> {
    return this.get('me', MeResponseSchema);
  }

  myTeams(): Observable<TeamListResponse> {
    return this.get('me/teams', TeamListResponseSchema);
  }

  createTeam(name: string): Observable<Team> {
    return this.post('teams', { name }, TeamResponseSchema);
  }

  /** Renombra o actualiza un equipo usando `PATCH /teams/:id`. */
  updateTeam(teamId: string, request: UpdateTeamRequest): Observable<Team> {
    return this.patch(`teams/${encodeURIComponent(teamId)}`, request, TeamResponseSchema);
  }

  /** Renombra el equipo con un nombre de 3 a 60 caracteres. */
  renameTeam(teamId: string, name: string): Observable<Team> {
    return this.updateTeam(teamId, { name });
  }

  /** Cierra el equipo confirmando su nombre actual. */
  closeTeam(teamId: string, confirmation: string): Observable<Team> {
    return this.updateTeam(teamId, { status: 'CERRADO', name: confirmation });
  }

  teamMembers(teamId: string): Observable<TeamMemberListResponse> {
    return this.get(`teams/${encodeURIComponent(teamId)}/members`, TeamMemberListResponseSchema);
  }

  updateMemberRole(
    teamId: string,
    userId: string,
    role: TeamRole,
  ): Observable<UpdateMemberRoleResponse> {
    return this.patch(
      `teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
      { role },
      UpdateMemberRoleResponseSchema,
    );
  }

  removeMember(teamId: string, userId: string): Observable<void> {
    return this.deleteVoid(
      `teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    );
  }

  /** Abandona un equipo usando la misma ruta DELETE con el id propio. */
  leaveTeam(teamId: string, userId: string): Observable<void> {
    return this.removeMember(teamId, userId);
  }

  createInvitation(teamId: string, email: string): Observable<CreateInvitationResponse> {
    return this.post(
      `teams/${encodeURIComponent(teamId)}/invitations`,
      { email },
      CreateInvitationResponseSchema,
    );
  }

  teamInvitations(teamId: string): Observable<TeamInvitationListResponse> {
    return this.get(
      `teams/${encodeURIComponent(teamId)}/invitations`,
      TeamInvitationListResponseSchema,
    );
  }

  cancelInvitation(teamId: string, invitationId: string): Observable<Invitation> {
    return this.delete(
      `teams/${encodeURIComponent(teamId)}/invitations/${encodeURIComponent(invitationId)}`,
      InvitationSchema,
    );
  }

  publicInvitation(token: string): Observable<PublicInvitation> {
    return this.get(`invitations/${encodeURIComponent(token)}`, PublicInvitationSchema);
  }

  acceptInvitation(token: string): Observable<AcceptInvitationResponse> {
    return this.post(
      `invitations/${encodeURIComponent(token)}/accept`,
      null,
      AcceptInvitationResponseSchema,
    );
  }

  rejectInvitation(token: string): Observable<RejectInvitationResponse> {
    return this.post(
      `invitations/${encodeURIComponent(token)}/reject`,
      null,
      RejectInvitationResponseSchema,
    );
  }

  private parse<T>(schema: ZodType<T>, payload: unknown): T {
    const result = schema.safeParse(payload);
    if (result.success) {
      return result.data;
    }

    throw new ApiError({
      kind: 'invalid-response',
      status: null,
      title: 'Respuesta inválida de la API',
      detail: 'La API devolvió una respuesta que no cumple el contrato esperado.',
    });
  }
}
