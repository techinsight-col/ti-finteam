import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { Team } from '@finteam/contracts';
import { ActiveTeamService } from '../src/index';

const teamA: Team = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hogar',
  status: 'ACTIVO',
  role: 'ADMIN',
};
const teamB: Team = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Pareja',
  status: 'ACTIVO',
  role: 'INTEGRANTE',
};

describe('ActiveTeamService', () => {
  it('expone el equipo activo y notifica cambios a los consumidores', () => {
    const service = new ActiveTeamService();

    expect(service.activeTeam()).toBeNull();
    expect(service.activeTeamId()).toBeNull();

    service.setActiveTeam(teamA);
    expect(service.activeTeam()).toEqual(teamA);
    expect(service.activeTeamId()).toBe(teamA.id);

    service.setActiveTeam(teamB);
    expect(service.activeTeam()).toEqual(teamB);
    expect(service.activeTeamId()).toBe(teamB.id);

    service.setActiveTeam(null);
    expect(service.activeTeam()).toBeNull();
    expect(service.activeTeamId()).toBeNull();
  });

  it('avisa a los oyentes cuando el usuario abandona un equipo y permite desuscribirse', () => {
    const service = new ActiveTeamService();
    const received: string[] = [];
    const unsubscribe = service.onTeamLeft((teamId) => received.push(teamId));

    service.notifyTeamLeft(teamA.id);
    expect(received).toEqual([teamA.id]);

    unsubscribe();
    service.notifyTeamLeft(teamB.id);
    expect(received).toEqual([teamA.id]);
  });
});
