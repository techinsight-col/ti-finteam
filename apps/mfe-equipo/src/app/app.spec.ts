import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import type {
  CreateInvitationResponse,
  Invitation,
  Team,
  TeamInvitation,
  TeamMember,
} from '@finteam/contracts';
import { ActiveTeamService, ApiClient, ApiError } from '@finteam/http-client';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';

const hogar: Team = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hogar',
  status: 'ACTIVO',
  role: 'ADMIN',
};

const pareja: Team = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Pareja',
  status: 'ACTIVO',
  role: 'INTEGRANTE',
};

const members: TeamMember[] = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Ana Admin',
    email: 'ana@example.com',
    avatar: 'https://example.com/ana.png',
    role: 'ADMIN',
    joinedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Beto Integrante',
    email: 'beto@example.com',
    avatar: null,
    role: 'INTEGRANTE',
    joinedAt: '2026-12-27T11:00:00.000Z',
  },
];

const invitation: CreateInvitationResponse = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  teamId: hogar.id,
  email: 'invitado@example.com',
  status: 'PENDIENTE',
  expiresAt: '2027-01-06T12:00:00.000Z',
  link: 'https://finteam.test/invitar/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd',
};

const listedInvitations: TeamInvitation[] = [
  {
    id: invitation.id,
    teamId: hogar.id,
    email: 'invitado@example.com',
    status: 'PENDIENTE',
    expiresAt: '2027-01-06T12:00:00.000Z',
    createdAt: '2026-12-30T12:00:00.000Z',
    invitedBy: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
    },
  },
  {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    teamId: hogar.id,
    email: 'vencida@example.com',
    status: 'EXPIRADA',
    expiresAt: '2026-12-20T12:00:00.000Z',
    createdAt: '2026-12-13T12:00:00.000Z',
    invitedBy: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Ana Admin',
      email: 'ana@example.com',
    },
  },
];

const cancelledInvitation: Invitation = {
  id: invitation.id,
  teamId: hogar.id,
  email: 'invitado@example.com',
  status: 'CANCELADA',
  expiresAt: '2027-01-06T12:00:00.000Z',
};

describe('App', () => {
  let teamMembers: ReturnType<typeof vi.fn>;
  let createInvitation: ReturnType<typeof vi.fn>;
  let teamInvitations: ReturnType<typeof vi.fn>;
  let cancelInvitation: ReturnType<typeof vi.fn>;
  let updateMemberRole: ReturnType<typeof vi.fn>;
  let removeMember: ReturnType<typeof vi.fn>;
  let leaveTeam: ReturnType<typeof vi.fn>;
  let me: ReturnType<typeof vi.fn>;
  let activeTeam: ActiveTeamService;

  beforeEach(async () => {
    teamMembers = vi.fn(() => of(members));
    createInvitation = vi.fn(() => of(invitation));
    teamInvitations = vi.fn(() => of(listedInvitations));
    cancelInvitation = vi.fn(() => of(cancelledInvitation));
    updateMemberRole = vi.fn(() => of(members[1]!));
    removeMember = vi.fn(() => of(undefined));
    leaveTeam = vi.fn(() => of(undefined));
    me = vi.fn(() =>
      of({
        id: members[0]!.id,
        name: members[0]!.name,
        email: members[0]!.email,
        avatar: members[0]!.avatar,
      }),
    );
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: ApiClient,
          useValue: {
            teamMembers,
            createInvitation,
            teamInvitations,
            cancelInvitation,
            updateMemberRole,
            removeMember,
            leaveTeam,
            me,
          },
        },
      ],
    }).compileComponents();

    activeTeam = TestBed.inject(ActiveTeamService);
  });

  it('should create the equipo remote', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('muestra estado de carga, luego la lista con avatar, rol y fecha de ingreso', () => {
    const pending = new Subject<TeamMember[]>();
    teamMembers.mockReturnValue(pending.asObservable());
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(teamMembers).toHaveBeenCalledWith(hogar.id);
    expect(compiled.querySelector('[data-testid="equipo-loading"]')?.textContent).toContain(
      'Cargando integrantes',
    );

    pending.next(members);
    pending.complete();
    fixture.detectChanges();

    expect(compiled.querySelector('[data-testid="equipo-loading"]')).toBeNull();
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('[data-testid="equipo-member-name"]')?.textContent).toContain(
      'Ana Admin',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-email"]')?.textContent).toContain(
      'ana@example.com',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Administrador',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-joined"]')?.textContent).toContain(
      '2026',
    );
    expect(items[0]?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/ana.png');
    expect(items[1]?.querySelector('img')).toBeNull();
    expect(items[1]?.querySelector('.member-card__avatar--fallback')?.textContent).toContain('BI');
    expect(items[1]?.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Integrante',
    );
  });

  it('muestra el estado de error y permite reintentar', () => {
    teamMembers
      .mockReturnValueOnce(throwError(() => new Error('fallo de red')))
      .mockReturnValueOnce(of(members));
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('[data-testid="equipo-error"]')?.textContent).toContain(
      'No se pudieron cargar los integrantes',
    );

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-retry"]')?.click();
    fixture.detectChanges();

    expect(teamMembers).toHaveBeenCalledTimes(2);
    expect(compiled.querySelector('[data-testid="equipo-error"]')).toBeNull();
    expect(compiled.querySelectorAll('[data-testid="equipo-member"]')).toHaveLength(2);
  });

  it('vuelve a consultar los integrantes cuando cambia el equipo activo', () => {
    const byTeam = new Map<string, Observable<TeamMember[]>>([
      [hogar.id, of(members)],
      [
        pareja.id,
        of([
          {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            name: 'Carla Pareja',
            email: 'carla@example.com',
            avatar: null,
            role: 'ADMIN',
            joinedAt: '2026-12-28T09:00:00.000Z',
          },
        ]),
      ],
    ]);
    teamMembers.mockImplementation((teamId: string) => byTeam.get(teamId) ?? of([]));
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).toContain(
      'Ana Admin',
    );

    activeTeam.setActiveTeam(pareja);
    fixture.detectChanges();

    expect(teamMembers).toHaveBeenCalledWith(pareja.id);
    expect(compiled.querySelector('[data-testid="remote-equipo-team"]')?.textContent).toContain(
      'Equipo activo: Pareja',
    );
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).toContain(
      'Carla Pareja',
    );
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).not.toContain(
      'Ana Admin',
    );
  });

  it('un administrador genera una invitación, ve el enlace una sola vez y lo copia', async () => {
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    });
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('[data-testid="invite-panel"]')?.textContent).toContain(
      'solo funciona con la cuenta de Google del correo invitado',
    );
    const input = compiled.querySelector<HTMLInputElement>('[data-testid="invite-email"]');
    expect(input).not.toBeNull();
    if (!input) return;
    input.value = '  Invitado@Example.com  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    compiled
      .querySelector<HTMLFormElement>('[data-testid="invite-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    expect(createInvitation).toHaveBeenCalledWith(hogar.id, 'Invitado@Example.com');
    expect(compiled.querySelector<HTMLInputElement>('[data-testid="invite-link"]')?.value).toBe(
      invitation.link,
    );
    expect(compiled.querySelector('[data-testid="invite-result"]')?.textContent).toContain(
      'invitado@example.com',
    );
    expect(compiled.querySelector('[data-testid="invite-expires"]')?.textContent).toContain('2027');

    compiled.querySelector<HTMLButtonElement>('[data-testid="invite-copy"]')?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(clipboardWrite).toHaveBeenCalledWith(invitation.link);
    expect(compiled.querySelector('[data-testid="invite-copy"]')?.textContent).toContain('Copiado');
  });

  it('muestra el error de la API al generar una invitación y oculta el enlace anterior', () => {
    createInvitation
      .mockReturnValueOnce(of(invitation))
      .mockReturnValueOnce(throwError(() => new Error('fallo de red')));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const form = compiled.querySelector<HTMLFormElement>('[data-testid="invite-form"]');
    const input = compiled.querySelector<HTMLInputElement>('[data-testid="invite-email"]');
    if (!form || !input) throw new Error('Formulario de invitación no renderizado');

    input.value = 'invitado@example.com';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    expect(compiled.querySelector('[data-testid="invite-link"]')).not.toBeNull();

    input.value = 'otra@example.com';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    expect(compiled.querySelector('[data-testid="invite-link"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="invite-error"]')?.textContent).toContain(
      'No se pudo generar la invitación',
    );
  });

  it('un administrador ve la lista de invitaciones con estado, quién invitó y fechas', () => {
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(teamInvitations).toHaveBeenCalledWith(hogar.id);
    const items = Array.from(compiled.querySelectorAll('[data-testid="invitation-item"]'));
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('[data-testid="invitation-email"]')?.textContent).toContain(
      'invitado@example.com',
    );
    expect(items[0]?.querySelector('[data-testid="invitation-status"]')?.textContent).toContain(
      'Pendiente',
    );
    expect(items[0]?.querySelector('[data-testid="invitation-inviter"]')?.textContent).toContain(
      'Ana Admin',
    );
    expect(items[0]?.querySelector('[data-testid="invitation-created"]')?.textContent).toContain(
      '2026',
    );
    expect(items[0]?.querySelector('[data-testid="invitation-expires"]')?.textContent).toContain(
      '2027',
    );
    expect(items[1]?.querySelector('[data-testid="invitation-status"]')?.textContent).toContain(
      'Expirada',
    );
    expect(items[1]?.querySelector('[data-testid="invitation-cancel"]')).toBeNull();
  });

  it('cancela una invitación pendiente y muestra su nuevo estado', () => {
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="invitation-cancel"]')?.click();
    fixture.detectChanges();

    expect(cancelInvitation).toHaveBeenCalledWith(hogar.id, invitation.id);
    const items = Array.from(compiled.querySelectorAll('[data-testid="invitation-item"]'));
    expect(items[0]?.querySelector('[data-testid="invitation-status"]')?.textContent).toContain(
      'Cancelada',
    );
    expect(items[0]?.querySelector('[data-testid="invitation-cancel"]')).toBeNull();
  });

  it('muestra el error al cancelar una invitación', () => {
    cancelInvitation.mockReturnValueOnce(throwError(() => new Error('conflicto')));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="invitation-cancel"]')?.click();
    fixture.detectChanges();

    expect(
      compiled.querySelector('[data-testid="invitation-cancel-error"]')?.textContent,
    ).toContain('No se pudo cancelar la invitación');
  });

  it('un integrante no administrador no ve el formulario ni la lista de invitaciones', () => {
    activeTeam.setActiveTeam(pareja);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('[data-testid="invite-panel"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="invite-form"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="invitations-panel"]')).toBeNull();
    expect(teamInvitations).not.toHaveBeenCalled();
  });

  it('oculta el enlace al cambiar de equipo activo', () => {
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const form = compiled.querySelector<HTMLFormElement>('[data-testid="invite-form"]');
    const input = compiled.querySelector<HTMLInputElement>('[data-testid="invite-email"]');
    if (!form || !input) throw new Error('Formulario de invitación no renderizado');

    input.value = 'invitado@example.com';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    expect(compiled.querySelector('[data-testid="invite-link"]')).not.toBeNull();

    activeTeam.setActiveTeam(pareja);
    fixture.detectChanges();

    expect(compiled.querySelector('[data-testid="invite-result"]')).toBeNull();
  });

  it('muestra un aviso sin consultar la API cuando no hay equipo activo', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(teamMembers).not.toHaveBeenCalled();
    expect(compiled.querySelector('[data-testid="remote-equipo-team"]')?.textContent).toContain(
      'Sin equipo activo',
    );
    expect(compiled.querySelector('[data-testid="equipo-empty"]')?.textContent).toContain(
      'Selecciona o crea un equipo',
    );
  });

  it('un administrador cambia el rol de un integrante y lo refleja en la lista', () => {
    const promoted: TeamMember = { ...members[1]!, role: 'ADMIN' };
    updateMemberRole.mockReturnValueOnce(of(promoted));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const selects = Array.from(
      compiled.querySelectorAll<HTMLSelectElement>('[data-testid="equipo-member-role-select"]'),
    );
    expect(selects).toHaveLength(2);
    expect(selects[1]?.value).toBe('INTEGRANTE');
    selects[1]!.value = 'ADMIN';
    selects[1]!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(updateMemberRole).toHaveBeenCalledWith(hogar.id, members[1]!.id, 'ADMIN');
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    expect(items[1]?.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Administrador',
    );
    expect(
      items
        .map((item) => item.querySelector('[data-testid="equipo-member-role-select"]'))
        .every((select) => select !== null),
    ).toBe(true);
  });

  it('al degradar a un administrador reordena la lista con los administradores primero', () => {
    const carla: TeamMember = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      name: 'Carla Admin',
      email: 'carla@example.com',
      avatar: null,
      role: 'ADMIN',
      joinedAt: '2026-12-27T12:00:00.000Z',
    };
    teamMembers.mockReturnValueOnce(of([members[0]!, carla, members[1]!]));
    updateMemberRole.mockReturnValueOnce(of({ ...carla, role: 'INTEGRANTE' }));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    const carlaSelect = items[1]?.querySelector<HTMLSelectElement>(
      '[data-testid="equipo-member-role-select"]',
    );
    expect(carlaSelect).not.toBeNull();
    if (!carlaSelect) return;
    carlaSelect.value = 'INTEGRANTE';
    carlaSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(updateMemberRole).toHaveBeenCalledWith(hogar.id, carla.id, 'INTEGRANTE');
    const names = Array.from(compiled.querySelectorAll('[data-testid="equipo-member-name"]')).map(
      (node) => node.textContent?.trim(),
    );
    expect(names).toEqual(['Ana Admin', 'Beto Integrante', 'Carla Admin']);
    const roles = Array.from(compiled.querySelectorAll('[data-testid="equipo-member-role"]')).map(
      (node) => node.textContent?.trim(),
    );
    expect(roles).toEqual(['Administrador', 'Integrante', 'Integrante']);
  });

  it('permite que un administrador cambie su propio rol', () => {
    updateMemberRole.mockReturnValueOnce(of({ ...members[0]!, role: 'INTEGRANTE' }));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const anaSelect = compiled.querySelector<HTMLSelectElement>(
      '[data-testid="equipo-member-role-select"]',
    );
    expect(anaSelect).not.toBeNull();
    if (!anaSelect) return;
    anaSelect.value = 'INTEGRANTE';
    anaSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(updateMemberRole).toHaveBeenCalledWith(hogar.id, members[0]!.id, 'INTEGRANTE');
    expect(
      compiled.querySelector('[data-testid="equipo-member"] [data-testid="equipo-member-role"]')
        ?.textContent,
    ).toContain('Integrante');
  });

  it('muestra el error de la API al cambiar el rol y restaura el selector', () => {
    updateMemberRole.mockReturnValueOnce(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 409,
            title: '\u00daltimo administrador',
            detail: 'El equipo debe conservar al menos un administrador activo.',
            code: 'ultimo_administrador',
          }),
      ),
    );
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const anaSelect = compiled.querySelector<HTMLSelectElement>(
      '[data-testid="equipo-member-role-select"]',
    );
    expect(anaSelect).not.toBeNull();
    if (!anaSelect) return;
    anaSelect.value = 'INTEGRANTE';
    anaSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(compiled.querySelector('[data-testid="equipo-role-error"]')?.textContent).toContain(
      'El equipo debe conservar al menos un administrador activo.',
    );
    expect(anaSelect.value).toBe('ADMIN');
    expect(compiled.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Administrador',
    );
  });

  it('un integrante no administrador no ve los selectores para cambiar roles', () => {
    activeTeam.setActiveTeam(pareja);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelectorAll('[data-testid="equipo-member-role-select"]')).toHaveLength(0);
    expect(updateMemberRole).not.toHaveBeenCalled();
  });

  it('un administrador retira a un integrante tras confirmar y lo quita de la lista', () => {
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    const betoItem = items[1];

    betoItem?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove"]')?.click();
    fixture.detectChanges();

    expect(removeMember).not.toHaveBeenCalled();
    expect(
      betoItem?.querySelector('[data-testid="equipo-member-remove-confirmation"]')?.textContent,
    ).toContain('Beto Integrante');
    betoItem
      ?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove-confirm"]')
      ?.click();
    fixture.detectChanges();

    expect(removeMember).toHaveBeenCalledWith(hogar.id, members[1]!.id);
    const names = Array.from(compiled.querySelectorAll('[data-testid="equipo-member-name"]')).map(
      (node) => node.textContent?.trim(),
    );
    expect(names).toEqual(['Ana Admin']);
    expect(compiled.querySelector('[data-testid="equipo-member-remove-confirmation"]')).toBeNull();
  });

  it('cancelar la confirmación de retiro no llama a la API ni quita al integrante', () => {
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    const betoItem = items[1];

    betoItem?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove"]')?.click();
    fixture.detectChanges();
    betoItem
      ?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove-cancel"]')
      ?.click();
    fixture.detectChanges();

    expect(removeMember).not.toHaveBeenCalled();
    expect(compiled.querySelectorAll('[data-testid="equipo-member"]')).toHaveLength(2);
    expect(betoItem?.querySelector('[data-testid="equipo-member-remove-confirmation"]')).toBeNull();
    expect(betoItem?.querySelector('[data-testid="equipo-member-remove"]')).not.toBeNull();
  });

  it('muestra el error 409 de último administrador al retirar y conserva al integrante', () => {
    removeMember.mockReturnValueOnce(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 409,
            title: '\u00daltimo administrador',
            detail: 'El equipo debe conservar al menos un administrador activo.',
            code: 'ultimo_administrador',
          }),
      ),
    );
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));

    items[0]?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove"]')?.click();
    fixture.detectChanges();
    items[0]
      ?.querySelector<HTMLButtonElement>('[data-testid="equipo-member-remove-confirm"]')
      ?.click();
    fixture.detectChanges();

    expect(removeMember).toHaveBeenCalledWith(hogar.id, members[0]!.id);
    expect(compiled.querySelector('[data-testid="equipo-remove-error"]')?.textContent).toContain(
      'El equipo debe conservar al menos un administrador activo.',
    );
    expect(compiled.querySelectorAll('[data-testid="equipo-member"]')).toHaveLength(2);
    expect(compiled.querySelector('[data-testid="equipo-member-remove-confirmation"]')).toBeNull();
  });

  it('un integrante no administrador no ve el botón de retirar', () => {
    activeTeam.setActiveTeam(pareja);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelectorAll('[data-testid="equipo-member-remove"]')).toHaveLength(0);
    expect(compiled.querySelectorAll('[data-testid="equipo-member-remove-confirm"]')).toHaveLength(
      0,
    );
    expect(removeMember).not.toHaveBeenCalled();
  });

  it('permite abandonar el equipo tras confirmar con el id propio y avisa al Shell', async () => {
    const leftTeamIds: string[] = [];
    activeTeam.onTeamLeft((teamId) => leftTeamIds.push(teamId));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave"]')?.click();
    fixture.detectChanges();

    expect(leaveTeam).not.toHaveBeenCalled();
    expect(
      compiled.querySelector('[data-testid="equipo-leave-confirmation"]')?.textContent,
    ).toContain('Hogar');

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave-confirm"]')?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(me).toHaveBeenCalledTimes(1);
    expect(leaveTeam).toHaveBeenCalledWith(hogar.id, members[0]!.id);
    expect(leftTeamIds).toEqual([hogar.id]);
    expect(compiled.querySelector('[data-testid="equipo-leave-confirmation"]')).toBeNull();
  });

  it('cancelar la confirmación de abandono no envía la petición', () => {
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave"]')?.click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave-cancel"]')?.click();
    fixture.detectChanges();

    expect(leaveTeam).not.toHaveBeenCalled();
    expect(compiled.querySelector('[data-testid="equipo-leave-confirmation"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="equipo-leave"]')).not.toBeNull();
  });

  it('indica al único integrante que debe cerrar el equipo', () => {
    teamMembers.mockReturnValueOnce(of([members[0]!]));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(
      compiled.querySelector('[data-testid="equipo-leave-only-member"]')?.textContent,
    ).toContain('cerrar el equipo');
  });

  it('muestra 409 de último administrador al abandonar y sugiere nombrar a otro o cerrar el equipo', async () => {
    leaveTeam.mockReturnValueOnce(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 409,
            title: 'Último administrador',
            detail:
              'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.',
            code: 'ultimo_administrador',
          }),
      ),
    );
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave"]')?.click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave-confirm"]')?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(leaveTeam).toHaveBeenCalledWith(hogar.id, members[0]!.id);
    const error = compiled.querySelector('[data-testid="equipo-leave-error"]')?.textContent;
    expect(error).toContain('nombrar a otro administrador');
    expect(error).toContain('cerrar el equipo');
    expect(compiled.querySelector('[data-testid="equipo-leave-confirmation"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="equipo-leave"]')).not.toBeNull();
  });

  it('informa si no se pudo identificar al usuario antes de abandonar', async () => {
    me.mockReturnValueOnce(throwError(() => new Error('sin perfil')));
    activeTeam.setActiveTeam(hogar);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave"]')?.click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-leave-confirm"]')?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(leaveTeam).not.toHaveBeenCalled();
    expect(compiled.querySelector('[data-testid="equipo-leave-error"]')?.textContent).toContain(
      'No se pudo identificar tu usuario',
    );
  });
});
