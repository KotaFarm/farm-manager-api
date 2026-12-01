import { describe, expect, it } from 'vitest';
import { editor, personLabel } from '../../../src/common/utils/audit';

describe('audit helpers', () => {
  it('names a person by name, else email, else Unknown; nobody is null', () => {
    expect(personLabel({ fullName: 'Gagan Mani', email: 'g@x.y' })).toBe('Gagan Mani');
    expect(personLabel({ fullName: null, email: 'g@x.y' })).toBe('g@x.y');
    expect(personLabel({ fullName: null, email: null })).toBe('Unknown');
    expect(personLabel(null)).toBeNull();
  });

  it('records the member who edits; workers have no profile id', () => {
    expect(editor({ kind: 'member', userId: 'u1' })).toBe('u1');
    expect(editor({ kind: 'worker', workerId: 'w1', name: 'R' })).toBeUndefined();
  });
});
