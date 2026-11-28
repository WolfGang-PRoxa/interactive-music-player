import { describe, expect, it } from 'vitest';
import { inviteUrl, looksLikeToken, validateToken } from '../src/main/discord';

const TOKEN = `${'A'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;

const answer = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('discord', () => {
  it("l'invitation porte l'application et les permissions vocales", () => {
    const url = new URL(inviteUrl('123'));
    expect(url.searchParams.get('client_id')).toBe('123');
    expect(url.searchParams.get('permissions')).toBe('19923984');
    expect(url.searchParams.get('scope')).toBe('bot applications.commands');
  });

  it('reconnaît la forme d’un jeton', () => {
    expect(looksLikeToken(TOKEN)).toBe(true);
    expect(looksLikeToken(` ${TOKEN} `)).toBe(true);
    expect(looksLikeToken('abc.def.ghi')).toBe(false);
    expect(looksLikeToken(`${TOKEN}.x`)).toBe(false);
    expect(looksLikeToken(TOKEN.replace('b', '$'))).toBe(false);
  });

  it('accepte, refuse ou signale une panne réseau', async () => {
    expect(await validateToken(TOKEN, answer(200, { id: '9', name: 'Bot' }))).toEqual({
      kind: 'accepted',
      id: '9',
      name: 'Bot',
    });
    expect(await validateToken(TOKEN, answer(401, {}))).toEqual({ kind: 'rejected' });
    expect(await validateToken(TOKEN, answer(500, {}))).toEqual({ kind: 'offline', reason: 'HTTP 500' });
    const down = (async () => {
      throw new Error('ENOTFOUND');
    }) as unknown as typeof fetch;
    expect(await validateToken(TOKEN, down)).toEqual({ kind: 'offline', reason: 'ENOTFOUND' });
  });
});
