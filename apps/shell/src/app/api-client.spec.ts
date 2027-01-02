import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL, ApiClient, apiErrorInterceptor, isApiError } from '@finteam/http-client';
import { firstValueFrom } from 'rxjs';

const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

describe('ApiClient', () => {
  let client: ApiClient;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'https://api.example.test/api/v1/' },
      ],
    });

    client = TestBed.inject(ApiClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('es un singleton y consulta health validando el contrato', async () => {
    expect(TestBed.inject(ApiClient)).toBe(client);

    const response = firstValueFrom(client.health());
    const request = http.expectOne('https://api.example.test/api/v1/health');
    expect(request.request.method).toBe('GET');
    request.flush(healthPayload);

    await expect(response).resolves.toEqual(healthPayload);
  });

  it('normaliza ProblemDetails usando el interceptor de errores', async () => {
    const response = firstValueFrom(client.health());
    const request = http.expectOne('https://api.example.test/api/v1/health');
    request.flush(
      {
        type: 'about:blank',
        title: 'Solicitud inválida',
        status: 400,
        detail: 'La solicitud contiene datos inválidos.',
        requestId: 'req-1',
      },
      {
        status: 400,
        statusText: 'Bad Request',
        headers: { 'content-type': 'application/problem+json' },
      },
    );

    try {
      await response;
      expect.unreachable('La petición debió fallar');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.kind).toBe('http');
        expect(error.status).toBe(400);
        expect(error.title).toBe('Solicitud inválida');
        expect(error.requestId).toBe('req-1');
      }
    }
  });

  it('consulta mis equipos y crea un equipo validando los contratos', async () => {
    const team = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hogar',
      status: 'ACTIVO',
      role: 'ADMIN',
    };

    const listResponse = firstValueFrom(client.myTeams());
    const listRequest = http.expectOne('https://api.example.test/api/v1/me/teams');
    expect(listRequest.request.method).toBe('GET');
    listRequest.flush([team]);
    await expect(listResponse).resolves.toEqual([team]);

    const createResponse = firstValueFrom(client.createTeam('Hogar'));
    const createRequest = http.expectOne('https://api.example.test/api/v1/teams');
    expect(createRequest.request.method).toBe('POST');
    expect(createRequest.request.body).toEqual({ name: 'Hogar' });
    createRequest.flush(team);
    await expect(createResponse).resolves.toEqual(team);
  });

  it('renombra y cierra un equipo con PATCH /teams/:id validando el contrato', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const renamed = {
      id: teamId,
      name: 'Hogar Renombrado',
      status: 'ACTIVO',
      role: 'ADMIN',
    };
    const closed = { ...renamed, status: 'CERRADO' };

    const renameResponse = firstValueFrom(client.renameTeam(teamId, 'Hogar Renombrado'));
    const renameRequest = http.expectOne(`https://api.example.test/api/v1/teams/${teamId}`);
    expect(renameRequest.request.method).toBe('PATCH');
    expect(renameRequest.request.body).toEqual({ name: 'Hogar Renombrado' });
    renameRequest.flush(renamed);
    await expect(renameResponse).resolves.toEqual(renamed);

    const closeResponse = firstValueFrom(client.closeTeam(teamId, 'Hogar Renombrado'));
    const closeRequest = http.expectOne(`https://api.example.test/api/v1/teams/${teamId}`);
    expect(closeRequest.request.method).toBe('PATCH');
    expect(closeRequest.request.body).toEqual({ status: 'CERRADO', name: 'Hogar Renombrado' });
    closeRequest.flush(closed);
    await expect(closeResponse).resolves.toEqual(closed);
  });

  it('consulta los integrantes de un equipo validando el contrato', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const member = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
      avatar: null,
      role: 'ADMIN',
      joinedAt: '2026-12-27T10:00:00.000Z',
    };

    const response = firstValueFrom(client.teamMembers(teamId));
    const request = http.expectOne(`https://api.example.test/api/v1/teams/${teamId}/members`);
    expect(request.request.method).toBe('GET');
    request.flush([member]);
    await expect(response).resolves.toEqual([member]);
  });

  it('cambia el rol de un integrante validando el contrato', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const member = {
      id: userId,
      name: 'Ana Admin',
      email: 'ana@example.com',
      avatar: null,
      role: 'INTEGRANTE',
      joinedAt: '2026-12-27T10:00:00.000Z',
    };

    const response = firstValueFrom(client.updateMemberRole(teamId, userId, 'INTEGRANTE'));
    const request = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/members/${userId}`,
    );
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ role: 'INTEGRANTE' });
    request.flush(member);
    await expect(response).resolves.toEqual(member);
  });

  it('retira a un integrante con DELETE 204 sin cuerpo', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    const response = firstValueFrom(client.removeMember(teamId, userId));
    const request = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/members/${userId}`,
    );
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await expect(response).resolves.toBeUndefined();
  });

  it('normaliza el 409 de último administrador al retirar a un integrante', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    const response = firstValueFrom(client.removeMember(teamId, userId));
    const request = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/members/${userId}`,
    );
    request.flush(
      {
        type: 'about:blank',
        title: 'Último administrador',
        status: 409,
        detail: 'El equipo debe conservar al menos un administrador activo.',
        requestId: 'req-409',
        code: 'ultimo_administrador',
      },
      {
        status: 409,
        statusText: 'Conflict',
        headers: { 'content-type': 'application/problem+json' },
      },
    );

    try {
      await response;
      expect.unreachable('La petición debió fallar');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.kind).toBe('http');
        expect(error.status).toBe(409);
        expect(error.code).toBe('ultimo_administrador');
        expect(error.detail).toBe('El equipo debe conservar al menos un administrador activo.');
        expect(error.requestId).toBe('req-409');
      }
    }
  });

  it('abandona un equipo con el propio id mediante DELETE 204 sin cuerpo', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    const response = firstValueFrom(client.leaveTeam(teamId, userId));
    const request = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/members/${userId}`,
    );
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await expect(response).resolves.toBeUndefined();
  });

  it('normaliza el 409 de último administrador al abandonar un equipo', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const detail =
      'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.';

    const response = firstValueFrom(client.leaveTeam(teamId, userId));
    const request = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/members/${userId}`,
    );
    request.flush(
      {
        type: 'about:blank',
        title: 'Último administrador',
        status: 409,
        detail,
        requestId: 'req-409-abandono',
        code: 'ultimo_administrador',
      },
      {
        status: 409,
        statusText: 'Conflict',
        headers: { 'content-type': 'application/problem+json' },
      },
    );

    try {
      await response;
      expect.unreachable('La petición debió fallar');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.kind).toBe('http');
        expect(error.status).toBe(409);
        expect(error.code).toBe('ultimo_administrador');
        expect(error.detail).toBe(detail);
        expect(error.requestId).toBe('req-409-abandono');
      }
    }
  });

  it('genera una invitación por enlace validando el contrato', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const invitation = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      teamId,
      email: 'persona@example.com',
      status: 'PENDIENTE',
      expiresAt: '2027-01-06T12:00:00.000Z',
      link: 'https://finteam.test/invitar/token-aleatorio',
    };

    const response = firstValueFrom(client.createInvitation(teamId, 'persona@example.com'));
    const request = http.expectOne(`https://api.example.test/api/v1/teams/${teamId}/invitations`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: 'persona@example.com' });
    request.flush(invitation);
    await expect(response).resolves.toEqual(invitation);
  });

  it('lista y cancela invitaciones validando los contratos', async () => {
    const teamId = '11111111-1111-4111-8111-111111111111';
    const invitationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const summary = {
      id: invitationId,
      teamId,
      email: 'persona@example.com',
      status: 'PENDIENTE',
      expiresAt: '2027-01-06T12:00:00.000Z',
      createdAt: '2026-12-30T12:00:00.000Z',
      invitedBy: {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'Ana Admin',
        email: 'ana@example.com',
      },
    };

    const listResponse = firstValueFrom(client.teamInvitations(teamId));
    const listRequest = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/invitations`,
    );
    expect(listRequest.request.method).toBe('GET');
    listRequest.flush([summary]);
    await expect(listResponse).resolves.toEqual([summary]);

    const cancelled = {
      id: invitationId,
      teamId,
      email: 'persona@example.com',
      status: 'CANCELADA',
      expiresAt: '2027-01-06T12:00:00.000Z',
    };
    const cancelResponse = firstValueFrom(client.cancelInvitation(teamId, invitationId));
    const cancelRequest = http.expectOne(
      `https://api.example.test/api/v1/teams/${teamId}/invitations/${invitationId}`,
    );
    expect(cancelRequest.request.method).toBe('DELETE');
    cancelRequest.flush(cancelled);
    await expect(cancelResponse).resolves.toEqual(cancelled);
  });

  it('consulta el resumen público de una invitación validando el contrato', async () => {
    const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';
    const summary = {
      teamName: 'Hogar Finanzas',
      invitedByName: 'Ana Admin',
      maskedEmail: 'i***@example.com',
      status: 'PENDIENTE',
    };

    const response = firstValueFrom(client.publicInvitation(token));
    const request = http.expectOne(
      `https://api.example.test/api/v1/invitations/${encodeURIComponent(token)}`,
    );
    expect(request.request.method).toBe('GET');
    request.flush(summary);
    await expect(response).resolves.toEqual(summary);
  });

  it('acepta y rechaza una invitación por enlace validando los contratos', async () => {
    const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';
    const accepted = {
      status: 'ACEPTADA',
      team: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hogar Finanzas',
        status: 'ACTIVO',
        role: 'INTEGRANTE',
      },
    };

    const acceptResponse = firstValueFrom(client.acceptInvitation(token));
    const acceptRequest = http.expectOne(
      `https://api.example.test/api/v1/invitations/${encodeURIComponent(token)}/accept`,
    );
    expect(acceptRequest.request.method).toBe('POST');
    acceptRequest.flush(accepted);
    await expect(acceptResponse).resolves.toEqual(accepted);

    const rejectResponse = firstValueFrom(client.rejectInvitation(token));
    const rejectRequest = http.expectOne(
      `https://api.example.test/api/v1/invitations/${encodeURIComponent(token)}/reject`,
    );
    expect(rejectRequest.request.method).toBe('POST');
    rejectRequest.flush({ status: 'RECHAZADA' });
    await expect(rejectResponse).resolves.toEqual({ status: 'RECHAZADA' });
  });

  it('normaliza errores de red', async () => {
    const response = firstValueFrom(client.health());
    http.expectOne('https://api.example.test/api/v1/health').error(new ProgressEvent('error'));

    try {
      await response;
      expect.unreachable('La petición debió fallar');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.kind).toBe('network');
        expect(error.detail).toContain('No se pudo conectar con la API');
      }
    }
  });

  it('rechaza respuestas que no cumplen el contrato', async () => {
    const response = firstValueFrom(client.health());
    http.expectOne('https://api.example.test/api/v1/health').flush({ status: 'ok' });

    try {
      await response;
      expect.unreachable('La petición debió fallar');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.kind).toBe('invalid-response');
      }
    }
  });
});
