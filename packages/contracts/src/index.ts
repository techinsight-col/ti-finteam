import { z } from 'zod';

/**
 * Contratos compartidos entre la API y el frontend.
 *
 * Este paquete es la única fuente de verdad para los tipos que cruzan la
 * frontera red. La API valida y serializa con estos esquemas y genera
 * `openapi.yaml` a partir de ellos.
 */

/** Versión del paquete de contratos, útil para diagnóstico. */
export const CONTRACTS_VERSION = '0.1.0';

/** Entornos soportados por la aplicación. */
export const EnvironmentSchema = z.enum(['local', 'dev', 'prod']);
export type Environment = z.infer<typeof EnvironmentSchema>;

/** Respuesta de `GET /api/v1/health`. */
export const HealthResponseSchema = z
  .object({
    status: z.literal('ok'),
    version: z.string().min(1),
    env: EnvironmentSchema,
    time: z.iso.datetime(),
  })
  .strict();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** Respuesta de `GET /api/v1/me` (US-1.4). */
export const MeResponseSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    email: z.email(),
    avatar: z.string().min(1).nullable(),
  })
  .strict();
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** Rol de un integrante dentro de un equipo. */
export const TeamRoleSchema = z.enum(['ADMIN', 'INTEGRANTE']);
export type TeamRole = z.infer<typeof TeamRoleSchema>;

/** Estado de un equipo. */
export const TeamStatusSchema = z.enum(['ACTIVO', 'CERRADO']);
export type TeamStatus = z.infer<typeof TeamStatusSchema>;

const TeamNameSchema = z
  .string()
  .trim()
  .min(3, 'El nombre debe tener entre 3 y 60 caracteres.')
  .max(60, 'El nombre debe tener entre 3 y 60 caracteres.');

/** Cuerpo de `POST /api/v1/teams` (US-1.6). */
export const CreateTeamRequestSchema = z
  .object({
    name: TeamNameSchema,
  })
  .strict();
export type CreateTeamRequest = z.infer<typeof CreateTeamRequestSchema>;

/**
 * Cuerpo de `PATCH /api/v1/teams/:id` (US-1.16).
 * Sin `status` renombra el equipo con `name`. Con `status: 'CERRADO'` cierra
 * el equipo de forma irreversible y `name` es el nombre actual del equipo
 * escrito como confirmación.
 */
export const UpdateTeamRequestSchema = z
  .object({
    name: TeamNameSchema,
    status: z.literal('CERRADO').optional(),
  })
  .strict();
export type UpdateTeamRequest = z.infer<typeof UpdateTeamRequestSchema>;

/**
 * Equipo visible para el usuario autenticado, con su rol.
 * Se usa en `POST /api/v1/teams` (201) y `GET /api/v1/me/teams` (US-1.6/US-1.7).
 */
export const TeamSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    status: TeamStatusSchema,
    role: TeamRoleSchema,
  })
  .strict();
export type Team = z.infer<typeof TeamSchema>;

/** Alias explícito para la respuesta de creación de equipo. */
export const TeamResponseSchema = TeamSchema;
export type TeamResponse = Team;

/** Respuesta de `PATCH /api/v1/teams/:id` (US-1.16). */
export const UpdateTeamResponseSchema = TeamSchema;
export type UpdateTeamResponse = Team;

/** Respuesta de `GET /api/v1/me/teams` (US-1.6/US-1.7). */
export const TeamListResponseSchema = z.array(TeamSchema);
export type TeamListResponse = z.infer<typeof TeamListResponseSchema>;

/** Integrante activo de un equipo (`GET /api/v1/teams/:id/members`, US-1.8). */
export const TeamMemberSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    email: z.email(),
    avatar: z.string().min(1).nullable(),
    role: TeamRoleSchema,
    joinedAt: z.iso.datetime(),
  })
  .strict();
export type TeamMember = z.infer<typeof TeamMemberSchema>;

/** Respuesta de `GET /api/v1/teams/:id/members` (US-1.8). */
export const TeamMemberListResponseSchema = z.array(TeamMemberSchema);
export type TeamMemberListResponse = z.infer<typeof TeamMemberListResponseSchema>;

/** Cuerpo de `PATCH /api/v1/teams/:id/members/:userId` (US-1.13). */
export const UpdateMemberRoleRequestSchema = z
  .object({
    role: TeamRoleSchema,
  })
  .strict();
export type UpdateMemberRoleRequest = z.infer<typeof UpdateMemberRoleRequestSchema>;

/** Respuesta de `PATCH /api/v1/teams/:id/members/:userId` (US-1.13). */
export const UpdateMemberRoleResponseSchema = TeamMemberSchema;
export type UpdateMemberRoleResponse = TeamMember;

/** Estado de una invitación por enlace. */
export const InvitationStatusSchema = z.enum([
  'PENDIENTE',
  'ACEPTADA',
  'RECHAZADA',
  'EXPIRADA',
  'CANCELADA',
]);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

/** Cuerpo de `POST /api/v1/teams/:id/invitations` (US-1.9). */
export const CreateInvitationRequestSchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254, 'El correo no puede superar los 254 caracteres.')
      .toLowerCase()
      .pipe(z.email('El correo no tiene un formato válido.')),
  })
  .strict();
export type CreateInvitationRequest = z.infer<typeof CreateInvitationRequestSchema>;

/** Invitación creada en `POST /api/v1/teams/:id/invitations` (US-1.9). */
export const InvitationSchema = z
  .object({
    id: z.uuid(),
    teamId: z.uuid(),
    email: z.email(),
    status: InvitationStatusSchema,
    expiresAt: z.iso.datetime(),
  })
  .strict();
export type Invitation = z.infer<typeof InvitationSchema>;

/**
 * Respuesta de `POST /api/v1/teams/:id/invitations` (US-1.9).
 * Incluye el enlace con el token en claro una sola vez; la base solo guarda su
 * hash SHA-256 y no se puede recuperar después.
 */
export const CreateInvitationResponseSchema = InvitationSchema.extend({
  link: z.url(),
}).strict();
export type CreateInvitationResponse = z.infer<typeof CreateInvitationResponseSchema>;

/** Perfil resumido de quien creó una invitación (US-1.10). */
export const InvitationInviterSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    email: z.email(),
  })
  .strict();
export type InvitationInviter = z.infer<typeof InvitationInviterSchema>;

/**
 * Invitación visible para un administrador en
 * `GET /api/v1/teams/:id/invitations` (US-1.10).
 */
export const TeamInvitationSchema = InvitationSchema.extend({
  invitedBy: InvitationInviterSchema,
  createdAt: z.iso.datetime(),
}).strict();
export type TeamInvitation = z.infer<typeof TeamInvitationSchema>;

/** Respuesta de `GET /api/v1/teams/:id/invitations` (US-1.10). */
export const TeamInvitationListResponseSchema = z.array(TeamInvitationSchema);
export type TeamInvitationListResponse = z.infer<typeof TeamInvitationListResponseSchema>;

/**
 * Resumen público de una invitación consultada por enlace (US-1.11).
 * Expone solo datos mínimos: equipo, invitador, correo enmascarado y estado.
 * Nunca incluye integrantes, datos financieros ni el correo completo.
 */
export const PublicInvitationSchema = z
  .object({
    teamName: z.string().min(1),
    invitedByName: z.string().min(1),
    maskedEmail: z.string().regex(/^[^*@\s]\*{3}@[^@\s]+$/),
    status: InvitationStatusSchema,
  })
  .strict();
export type PublicInvitation = z.infer<typeof PublicInvitationSchema>;

/**
 * Respuesta de `POST /api/v1/invitations/:token/accept` (US-1.12).
 * Incluye el equipo ya activo con el rol de la membresia creada o reactivada.
 */
export const AcceptInvitationResponseSchema = z
  .object({
    status: z.literal('ACEPTADA'),
    team: TeamSchema,
  })
  .strict();
export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponseSchema>;

/** Respuesta de `POST /api/v1/invitations/:token/reject` (US-1.12). */
export const RejectInvitationResponseSchema = z
  .object({
    status: z.literal('RECHAZADA'),
  })
  .strict();
export type RejectInvitationResponse = z.infer<typeof RejectInvitationResponseSchema>;

/** Detalle de un error de validación de Zod. */
export const ValidationIssueSchema = z
  .object({
    path: z.string(),
    message: z.string(),
  })
  .strict();
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

/**
 * Formato uniforme de error basado en RFC 9457 (`application/problem+json`).
 * `requestId` permite correlacionar la respuesta con el registro del servidor.
 * `code` identifica el error de dominio cuando aplica (por ejemplo
 * `token_expirado` en los 401 de autenticación).
 */
export const ProblemDetailsSchema = z
  .object({
    type: z.string().min(1),
    title: z.string().min(1),
    status: z.number().int().min(100).max(599),
    detail: z.string(),
    instance: z.string().optional(),
    requestId: z.string().min(1),
    code: z.string().min(1).optional(),
    /** Correo esperado enmascarado en errores de coincidencia de invitación. */
    maskedEmail: z
      .string()
      .regex(/^[^*@\s]\*{3}@[^@\s]+$/)
      .optional(),
    errors: z.array(ValidationIssueSchema).optional(),
  })
  .strict();
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;
