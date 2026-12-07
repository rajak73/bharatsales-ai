import { describe, expect, it } from 'vitest';
import { addIds } from './normalizeIds';

describe('addIds', () => {
  it('copies _id to id on nested objects and arrays', () => {
    const data = {
      _id: 'o1',
      outlet: { _id: 'out1', name: 'Shop' },
      items: [{ _id: 'i1' }, { _id: 7 }],
    };
    addIds(data);
    expect(data).toEqual({
      _id: 'o1',
      id: 'o1',
      outlet: { _id: 'out1', id: 'out1', name: 'Shop' },
      items: [
        { _id: 'i1', id: 'i1' },
        { _id: 7, id: '7' },
      ],
    });
  });

  it('keeps an existing id and ignores non-scalar _id values', () => {
    const data = { id: 'keep', _id: 'other', ref: { _id: { $oid: 'x' } } };
    addIds(data);
    expect(data.id).toBe('keep');
    expect(data.ref).toEqual({ _id: { $oid: 'x' } });
  });

  it('returns primitives and null unchanged', () => {
    expect(addIds(null)).toBeNull();
    expect(addIds('text')).toBe('text');
    expect(addIds(3)).toBe(3);
  });

  it('stops descending after 8 levels', () => {
    let deep: Record<string, unknown> = { _id: 'bottom' };
    for (let i = 0; i < 10; i++) deep = { child: deep };
    addIds(deep);
    let node = deep;
    for (let i = 0; i < 10; i++) node = node.child as Record<string, unknown>;
    expect(node).toEqual({ _id: 'bottom' });
  });
});
