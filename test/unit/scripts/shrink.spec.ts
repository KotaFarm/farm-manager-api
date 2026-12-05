import { describe, expect, it } from 'vitest';
import { md5Of, planShrink, SHRINK_MIN_BYTES } from '../../../scripts/import/shrink';

const big = SHRINK_MIN_BYTES + 1;

describe('planShrink', () => {
  it('replaces only big AppSheet JPEGs whose exact bytes are in Drive', () => {
    const plan = planShrink(
      [
        { path: 'farm/activities/appsheet/a-1.jpg', size: big, eTag: '"AAA"' },
        { path: 'farm/tree-checks/appsheet/b-full.JPEG', size: big, eTag: '"bbb"' },
        { path: 'farm/harvests/appsheet/c.jpg', size: big, eTag: '"ccc"' },
        { path: 'farm/harvests/appsheet/d.png', size: big, eTag: '"ddd"' },
        { path: 'farm/activities/appsheet/e-1.jpg', size: SHRINK_MIN_BYTES, eTag: '"eee"' },
        { path: 'farm/activities/new.jpg', size: big, eTag: '"fff"' },
        { path: 'sizes/400/farm/activities/appsheet/a-1.jpg', size: big, eTag: '"aaa"' },
      ],
      [
        { id: 'd1', md5Checksum: 'aaa' },
        { id: 'd2', md5Checksum: 'BBB' },
        { id: 'd3' },
        { id: 'd4', md5Checksum: 'ddd' },
      ],
    );
    expect(plan.todo.map((t) => [t.file.path, t.driveId])).toEqual([
      ['farm/activities/appsheet/a-1.jpg', 'd1'],
      ['farm/tree-checks/appsheet/b-full.JPEG', 'd2'],
    ]);
    expect(plan.notInDrive.map((f) => f.path)).toEqual(['farm/harvests/appsheet/c.jpg']);
    expect(plan.notJpeg).toBe(1);
    expect(plan.alreadySmall).toBe(1);
  });

  it('reads the MD5 out of an eTag', () => {
    expect(md5Of('"ABC123"')).toBe('abc123');
  });
});
