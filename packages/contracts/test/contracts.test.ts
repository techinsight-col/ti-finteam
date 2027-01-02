import { describe, expect, it } from 'vitest';
import {
  AcceptInvitationResponseSchema,
  CreateInvitationRequestSchema,
  CreateInvitationResponseSchema,
  CreateTeamRequestSchema,
  HealthResponseSchema,
  MeResponseSchema,
  ProblemDetailsSchema,
  PublicInvitationSchema,
  RejectInvitationResponseSchema,
  TeamInvitationSchema,
  TeamMemberSchema,
  TeamSchema,
  UpdateMemberRoleRequestSchema,
  UpdateMemberRoleResponseSchema,
  UpdateTeamRequestSchema,
  UpdateTeamResponseSchema,
} from '../src/index';

describe('HealthResponseSchema', () => {
  it('acepta una respuesta de salud válida', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(parsed.env).toBe('dev');
  });

  it('rechaza un entorno desconocido', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      version: '0.1.0',
      env: 'staging',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rechaza un estado distinto de ok', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'error',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rechaza campos extra', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
      extra: true,
    });

    expect(result.success).toBe(false);
  });
});

describe('MeResponseSchema', () => {
  it('acepta un perfil válido con avatar o sin él', () => {
    const withAvatar = MeResponseSchema.parse({
      id: 'user-1',
      name: 'Ana Prueba',
      email: 'ana@example.com',
      avatar: 'https://example.com/ana.png',
    });
    const withoutAvatar = MeResponseSchema.parse({
      id: 'user-1',
      name: 'Ana Prueba',
      email: 'ana@example.com',
      avatar: null,
    });

    expect(withAvatar.name).toBe('Ana Prueba');
    expect(withoutAvatar.avatar).toBeNull();
  });

  it('rechaza correos inválidos, campos vacíos y campos extra', () => {
    expect(
      MeResponseSchema.safeParse({
        id: 'user-1',
        name: 'Ana Prueba',
        email: 'no-es-un-correo',
        avatar: null,
      }).success,
    ).toBe(false);
    expect(
      MeResponseSchema.safeParse({
        id: '',
        name: 'Ana Prueba',
        email: 'ana@example.com',
        avatar: null,
      }).success,
    ).toBe(false);
    expect(
      MeResponseSchema.safeParse({
        id: 'user-1',
        name: 'Ana Prueba',
        email: 'ana@example.com',
        avatar: null,
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('CreateTeamRequestSchema', () => {
  it('recorta espacios y exige entre 3 y 60 caracteres', () => {
    expect(CreateTeamRequestSchema.parse({ name: '  Hogar  ' })).toEqual({ name: 'Hogar' });
    expect(CreateTeamRequestSchema.safeParse({ name: '  ab  ' }).success).toBe(false);
    expect(CreateTeamRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(CreateTeamRequestSchema.safeParse({ name: 'a'.repeat(61) }).success).toBe(false);
    expect(CreateTeamRequestSchema.safeParse({ name: 'a'.repeat(60) }).success).toBe(true);
  });

  it('rechaza campos extra y nombres que no son texto', () => {
    expect(CreateTeamRequestSchema.safeParse({ name: 'Hogar', extra: true }).success).toBe(false);
    expect(CreateTeamRequestSchema.safeParse({ name: 123 }).success).toBe(false);
  });
});

describe('TeamSchema', () => {
  it('acepta un equipo valido con su rol', () => {
    const team = TeamSchema.parse({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hogar',
      status: 'ACTIVO',
      role: 'ADMIN',
    });
    expect(team.role).toBe('ADMIN');
  });

  it('rechaza estados o roles desconocidos y campos extra', () => {
    expect(
      TeamSchema.safeParse({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hogar',
        status: 'PENDIENTE',
        role: 'ADMIN',
      }).success,
    ).toBe(false);
    expect(
      TeamSchema.safeParse({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hogar',
        status: 'ACTIVO',
        role: 'OWNER',
      }).success,
    ).toBe(false);
    expect(
      TeamSchema.safeParse({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Hogar',
        status: 'ACTIVO',
        role: 'ADMIN',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('TeamMemberSchema', () => {
  it('acepta un integrante activo con avatar opcional y fecha ISO', () => {
    const member = TeamMemberSchema.parse({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
      avatar: 'https://example.com/ana.png',
      role: 'ADMIN',
      joinedAt: '2026-12-27T10:00:00.000Z',
    });
    const withoutAvatar = TeamMemberSchema.parse({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      name: 'Beto Integrante',
      email: 'beto@example.com',
      avatar: null,
      role: 'INTEGRANTE',
      joinedAt: '2026-12-27T11:00:00.000Z',
    });

    expect(member.role).toBe('ADMIN');
    expect(withoutAvatar.avatar).toBeNull();
  });

  it('rechaza rol, correo, avatar o fecha inválidos y campos extra', () => {
    const validMember = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
      avatar: null,
      role: 'ADMIN',
      joinedAt: '2026-12-27T10:00:00.000Z',
    };

    expect(TeamMemberSchema.safeParse({ ...validMember, role: 'OWNER' }).success).toBe(false);
    expect(TeamMemberSchema.safeParse({ ...validMember, email: 'no-es-correo' }).success).toBe(
      false,
    );
    expect(TeamMemberSchema.safeParse({ ...validMember, avatar: '' }).success).toBe(false);
    expect(TeamMemberSchema.safeParse({ ...validMember, joinedAt: '27/12/2026' }).success).toBe(
      false,
    );
    expect(TeamMemberSchema.safeParse({ ...validMember, extra: true }).success).toBe(false);
  });
});

describe('UpdateMemberRoleRequestSchema', () => {
  it('acepta ADMIN e INTEGRANTE y rechaza roles invalidos', () => {
    expect(UpdateMemberRoleRequestSchema.parse({ role: 'ADMIN' })).toEqual({ role: 'ADMIN' });
    expect(UpdateMemberRoleRequestSchema.parse({ role: 'INTEGRANTE' })).toEqual({
      role: 'INTEGRANTE',
    });
    expect(UpdateMemberRoleRequestSchema.safeParse({ role: 'OWNER' }).success).toBe(false);
    expect(UpdateMemberRoleRequestSchema.safeParse({ role: 'admin' }).success).toBe(false);
  });

  it('rechaza cuerpo vacio, campos extra y tipos que no son texto', () => {
    expect(UpdateMemberRoleRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateMemberRoleRequestSchema.safeParse({ role: 'ADMIN', extra: true }).success).toBe(
      false,
    );
    expect(UpdateMemberRoleRequestSchema.safeParse({ role: 1 }).success).toBe(false);
  });
});

describe('UpdateMemberRoleResponseSchema', () => {
  it('reutiliza el contrato TeamMember con el rol actualizado', () => {
    const parsed = UpdateMemberRoleResponseSchema.parse({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
      avatar: null,
      role: 'INTEGRANTE',
      joinedAt: '2026-12-27T10:00:00.000Z',
    });
    expect(parsed.role).toBe('INTEGRANTE');
    expect(
      UpdateMemberRoleResponseSchema.safeParse({
        ...parsed,
        role: 'SUPERADMIN',
      }).success,
    ).toBe(false);
  });
});

describe('CreateInvitationRequestSchema', () => {
  it('recorta espacios, pasa a minúsculas y valida el correo', () => {
    expect(CreateInvitationRequestSchema.parse({ email: '  Persona@Example.COM  ' })).toEqual({
      email: 'persona@example.com',
    });
    expect(CreateInvitationRequestSchema.safeParse({ email: 'no-es-un-correo' }).success).toBe(
      false,
    );
    expect(
      CreateInvitationRequestSchema.safeParse({ email: `${'a'.repeat(255)}@example.com` }).success,
    ).toBe(false);
    expect(
      CreateInvitationRequestSchema.safeParse({
        email: `${'a'.repeat(242)}@example.com`,
      }).success,
    ).toBe(true);
  });

  it('rechaza campos extra y correos que no son texto', () => {
    expect(
      CreateInvitationRequestSchema.safeParse({ email: 'ana@example.com', extra: true }).success,
    ).toBe(false);
    expect(CreateInvitationRequestSchema.safeParse({ email: 123 }).success).toBe(false);
  });
});

describe('CreateInvitationResponseSchema', () => {
  const invitation = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    teamId: '11111111-1111-4111-8111-111111111111',
    email: 'invitado@example.com',
    status: 'PENDIENTE',
    expiresAt: '2027-01-06T12:00:00.000Z',
    link: 'https://finteam.test/invitar/token-aleatorio',
  };

  it('acepta una invitación creada con enlace', () => {
    expect(CreateInvitationResponseSchema.parse(invitation).status).toBe('PENDIENTE');
  });

  it('rechaza estados desconocidos, enlaces inválidos y campos extra', () => {
    expect(
      CreateInvitationResponseSchema.safeParse({ ...invitation, status: 'BORRADA' }).success,
    ).toBe(false);
    expect(
      CreateInvitationResponseSchema.safeParse({ ...invitation, link: 'no-es-url' }).success,
    ).toBe(false);
    expect(CreateInvitationResponseSchema.safeParse({ ...invitation, extra: true }).success).toBe(
      false,
    );
  });
});

describe('TeamInvitationSchema', () => {
  const invitation = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    teamId: '11111111-1111-4111-8111-111111111111',
    email: 'invitado@example.com',
    status: 'PENDIENTE',
    expiresAt: '2027-01-06T12:00:00.000Z',
    createdAt: '2026-12-30T12:00:00.000Z',
    invitedBy: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      name: 'Ana Admin',
      email: 'ana@example.com',
    },
  };

  it('acepta una invitación con invitante y fecha de creación', () => {
    expect(TeamInvitationSchema.parse(invitation).status).toBe('PENDIENTE');
  });

  it('rechaza estados, invitantes o fechas inválidas y campos extra', () => {
    expect(TeamInvitationSchema.safeParse({ ...invitation, status: 'BORRADA' }).success).toBe(
      false,
    );
    expect(TeamInvitationSchema.safeParse({ ...invitation, invitedBy: { id: 'x' } }).success).toBe(
      false,
    );
    expect(TeamInvitationSchema.safeParse({ ...invitation, createdAt: '30/12/2026' }).success).toBe(
      false,
    );
    expect(TeamInvitationSchema.safeParse({ ...invitation, extra: true }).success).toBe(false);
  });
});

describe('PublicInvitationSchema', () => {
  const invitation = {
    teamName: 'Hogar',
    invitedByName: 'Ana Admin',
    maskedEmail: 'a***@gmail.com',
    status: 'PENDIENTE',
  };

  it('acepta el resumen público mínimo de una invitación', () => {
    expect(PublicInvitationSchema.parse(invitation)).toEqual(invitation);
  });

  it('rechaza correos sin enmascarar, estados inválidos y campos extra', () => {
    expect(
      PublicInvitationSchema.safeParse({ ...invitation, maskedEmail: 'ana@gmail.com' }).success,
    ).toBe(false);
    expect(PublicInvitationSchema.safeParse({ ...invitation, status: 'BORRADA' }).success).toBe(
      false,
    );
    expect(
      PublicInvitationSchema.safeParse({ ...invitation, email: 'ana@gmail.com' }).success,
    ).toBe(false);
    expect(PublicInvitationSchema.safeParse({ ...invitation, members: [] }).success).toBe(false);
  });
});

describe('AcceptInvitationResponseSchema', () => {
  const response = {
    status: 'ACEPTADA',
    team: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hogar',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    },
  };

  it('acepta la invitación con el equipo activo y rol INTEGRANTE', () => {
    expect(AcceptInvitationResponseSchema.parse(response)).toEqual(response);
  });

  it('rechaza estados, equipos inválidos y campos extra', () => {
    expect(
      AcceptInvitationResponseSchema.safeParse({ ...response, status: 'PENDIENTE' }).success,
    ).toBe(false);
    expect(
      AcceptInvitationResponseSchema.safeParse({ ...response, team: { id: 'x' } }).success,
    ).toBe(false);
    expect(AcceptInvitationResponseSchema.safeParse({ ...response, extra: true }).success).toBe(
      false,
    );
  });
});

describe('RejectInvitationResponseSchema', () => {
  it('acepta el rechazo con estado RECHAZADA', () => {
    expect(RejectInvitationResponseSchema.parse({ status: 'RECHAZADA' })).toEqual({
      status: 'RECHAZADA',
    });
  });

  it('rechaza otros estados y campos extra', () => {
    expect(RejectInvitationResponseSchema.safeParse({ status: 'ACEPTADA' }).success).toBe(false);
    expect(
      RejectInvitationResponseSchema.safeParse({ status: 'RECHAZADA', extra: true }).success,
    ).toBe(false);
  });
});

describe('ProblemDetailsSchema', () => {
  it('acepta un código de dominio opcional', () => {
    const parsed = ProblemDetailsSchema.parse({
      type: 'about:blank',
      title: 'Token expirado',
      status: 401,
      detail: 'El token de acceso ha expirado.',
      requestId: 'req-1',
      code: 'token_expirado',
    });

    expect(parsed.code).toBe('token_expirado');
  });

  it('acepta el correo esperado enmascarado y rechaza uno sin enmascarar', () => {
    const base = {
      type: 'about:blank',
      title: 'Correo no coincide',
      status: 403,
      detail: 'La invitación fue enviada a otro correo electrónico.',
      requestId: 'req-1',
      code: 'correo_no_coincide',
    };

    expect(
      ProblemDetailsSchema.parse({ ...base, maskedEmail: 'i***@example.com' }).maskedEmail,
    ).toBe('i***@example.com');
    expect(
      ProblemDetailsSchema.safeParse({ ...base, maskedEmail: 'invitado@example.com' }).success,
    ).toBe(false);
  });

  it('acepta un problema con requestId', () => {
    const parsed = ProblemDetailsSchema.parse({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'La solicitud contiene datos inválidos.',
      requestId: 'req-1',
      errors: [{ path: 'nombre', message: 'Expected string' }],
    });

    expect(parsed.status).toBe(400);
    expect(parsed.errors).toHaveLength(1);
  });

  it('exige requestId y un status válido', () => {
    expect(
      ProblemDetailsSchema.safeParse({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'x',
      }).success,
    ).toBe(false);

    expect(
      ProblemDetailsSchema.safeParse({
        type: 'about:blank',
        title: 'Bad Request',
        status: 99,
        detail: 'x',
        requestId: 'req-1',
      }).success,
    ).toBe(false);
  });
});

describe('UpdateTeamRequestSchema', () => {
  it('acepta un renombrado con el nombre recortado', () => {
    expect(UpdateTeamRequestSchema.parse({ name: '  Hogar Nuevo  ' })).toEqual({
      name: 'Hogar Nuevo',
    });
  });

  it('acepta el cierre con estado CERRADO y el nombre como confirmación', () => {
    expect(UpdateTeamRequestSchema.parse({ status: 'CERRADO', name: 'Hogar' })).toEqual({
      status: 'CERRADO',
      name: 'Hogar',
    });
  });

  it('rechaza nombres fuera de 3 a 60 caracteres, estados desconocidos y campos extra', () => {
    expect(UpdateTeamRequestSchema.safeParse({ name: '  ab  ' }).success).toBe(false);
    expect(UpdateTeamRequestSchema.safeParse({ name: 'a'.repeat(61) }).success).toBe(false);
    expect(UpdateTeamRequestSchema.safeParse({ name: 'Hogar', status: 'ACTIVO' }).success).toBe(
      false,
    );
    expect(UpdateTeamRequestSchema.safeParse({ name: 'Hogar', extra: true }).success).toBe(false);
    expect(UpdateTeamRequestSchema.safeParse({ status: 'CERRADO' }).success).toBe(false);
  });
});

describe('UpdateTeamResponseSchema', () => {
  it('acepta un equipo activo o cerrado con rol', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hogar',
      role: 'ADMIN',
    };
    expect(UpdateTeamResponseSchema.parse({ ...base, status: 'ACTIVO' }).status).toBe('ACTIVO');
    expect(UpdateTeamResponseSchema.parse({ ...base, status: 'CERRADO' }).status).toBe('CERRADO');
    expect(UpdateTeamResponseSchema.safeParse({ ...base, status: 'BORRADO' }).success).toBe(false);
  });
});
