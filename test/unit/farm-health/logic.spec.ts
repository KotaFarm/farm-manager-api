import { describe, expect, it } from 'vitest';
import { farmHealthConfig } from '../../../src/modules/farm-health/farm-health.config';
import {
  addDays,
  answerJson,
  costUsd,
  isoDay,
  istDay,
  monthStartOf,
  photoEstimateUsd,
  photoRequest,
  reportEstimateUsd,
  reportRequest,
  scaleMismatches,
  toPhotoNote,
  toReport,
  weekStartOf,
  type PhotoContext,
  type PhotoNoteBody,
} from '../../../src/modules/farm-health/farm-health.logic';

describe('farmHealthConfig', () => {
  it('is off without farms or an API key', () => {
    expect(farmHealthConfig({})).toBeNull();
    expect(farmHealthConfig({ FARM_HEALTH_FARMS: ' , ', ANTHROPIC_API_KEY: 'k' })).toBeNull();
    expect(farmHealthConfig({ FARM_HEALTH_FARMS: 'kovana' })).toBeNull();
  });

  it('has thrifty defaults', () => {
    expect(farmHealthConfig({ FARM_HEALTH_FARMS: ' Kovana, demo ', ANTHROPIC_API_KEY: 'k' })).toEqual({
      farms: ['kovana', 'demo'],
      model: 'claude-sonnet-5-5',
      monthlyUsd: 2,
      perGroup: 3,
      perWeek: 30,
      apiOrigin: null,
    });
  });

  it('reads its settings; bad numbers fall back', () => {
    const base = { FARM_HEALTH_FARMS: 'kovana', ANTHROPIC_API_KEY: 'k' };
    expect(farmHealthConfig({
      ...base, FARM_HEALTH_MODEL: 'claude-haiku-5-5', FARM_HEALTH_MONTHLY_USD: '0.5', FARM_HEALTH_PER_GROUP: '2.7',
      FARM_HEALTH_PER_WEEK: '-1', FARM_HEALTH_API_ORIGIN: 'https://api.example.com/',
    })).toMatchObject({ model: 'claude-haiku-5-5', monthlyUsd: 0.5, perGroup: 2, perWeek: 30, apiOrigin: 'https://api.example.com' });
    expect(farmHealthConfig({ ...base, FARM_HEALTH_MONTHLY_USD: 'lots', VERCEL_PROJECT_PRODUCTION_URL: 'kovana-farm-api.vercel.app' }))
      .toMatchObject({ monthlyUsd: 2, apiOrigin: 'https://kovana-farm-api.vercel.app' });
  });
});

describe('weeks and months (India time)', () => {
  it('finds the India day, its Monday and its month', () => {
    // 2026-12-06 20:00 UTC is already Monday 7 Dec in India.
    const day = istDay(Date.parse('2026-12-06T20:00:00Z'));
    expect(isoDay(day)).toBe('2026-12-07');
    expect(isoDay(weekStartOf(day))).toBe('2026-12-07');
    expect(isoDay(weekStartOf(new Date('2026-12-06')))).toBe('2026-11-30'); // a Sunday
    expect(isoDay(addDays(day, -7))).toBe('2026-11-30');
    expect(isoDay(monthStartOf(day))).toBe('2026-12-01');
  });
});

describe('prices', () => {
  it('prices tokens by model; batches cost half; unknown models are priced high', () => {
    const u = { input_tokens: 1_000_000, output_tokens: 100_000 };
    expect(costUsd('claude-sonnet-5-5', u, false)).toBe(3);
    expect(costUsd('claude-sonnet-5-5', u, true)).toBe(1.5);
    expect(costUsd('claude-haiku-5-5', u, false)).toBeCloseTo(0.15);
    expect(costUsd('claude-opus-5-5', u, false)).toBe(6);
    expect(costUsd('mystery', u, false)).toBe(6);
  });

  it('reserves a little more than a photo or a report really costs', () => {
    expect(photoEstimateUsd('claude-sonnet-5-5')).toBeCloseTo(0.0036);
    expect(reportEstimateUsd('claude-sonnet-5-5')).toBeCloseTo(0.041);
  });
});

const ctx: PhotoContext = { date: '2026-12-01', what: 'Harvest: Guava', where: null, note: null, loggedKg: 17 };

describe('photo requests', () => {
  it('sends the photo by link with short facts, low effort and no thinking on Sonnet 5.5', () => {
    const r = photoRequest('claude-sonnet-5-5', 'https://api/v1/photos?p=x&w=1024', ctx);
    expect(r).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 400, thinking: { type: 'between_tools' }, output_config: { effort: 'low' } });
    const content = r.messages[0].content as { type: string; text?: string; source?: unknown }[];
    expect(content[0]).toEqual({ type: 'image', source: { type: 'url', url: 'https://api/v1/photos?p=x&w=1024' } });
    expect(content[1].text).toBe('Date: 2026-12-01\nHarvest: Guava\nWeight typed in: 17 kg');
  });

  it('adds where and the note when known; other models get no thinking setting', () => {
    const r = photoRequest('claude-haiku-5-5', 'u', { ...ctx, where: 'Okra Field', note: 'pods', loggedKg: null });
    expect(r.thinking).toBeUndefined();
    expect((r.messages[0].content as { text?: string }[])[1].text).toBe('Date: 2026-12-01\nHarvest: Guava\nWhere: Okra Field\nWorker\'s note: pods');
  });
});

describe('reading answers', () => {
  const msg = (text: string | null, stop = 'end_turn') => ({
    stop_reason: stop,
    content: text === null ? [] : [{ type: 'thinking', thinking: '' }, { type: 'text', text }],
  }) as never;

  it('reads JSON only from a finished answer', () => {
    expect(answerJson(msg('{"a":1}'))).toEqual({ a: 1 });
    expect(answerJson(msg('{"a":1}', 'refusal'))).toBeNull();
    expect(answerJson(msg(null))).toBeNull();
    expect(answerJson(msg('not json'))).toBeNull();
  });

  it('keeps only the photo note shape', () => {
    expect(toPhotoNote(null)).toBeNull();
    expect(toPhotoNote('x')).toBeNull();
    expect(toPhotoNote({ useful: 'yes', summary: 's' })).toBeNull();
    expect(toPhotoNote({ useful: true })).toBeNull();
    expect(toPhotoNote({ useful: true, health: 9.4, issues: ['a', 2, 'b', 'c', 'd'], soil: 'dry', scaleKg: 1.937, summary: 's' }))
      .toEqual({ useful: true, health: 5, issues: ['a', 'b', 'c'], soil: 'dry', scaleKg: 1.937, summary: 's' });
    expect(toPhotoNote({ useful: false, health: 0.2, issues: 'none', soil: 3, scaleKg: Infinity, summary: 's' }))
      .toEqual({ useful: false, health: 1, issues: [], soil: null, scaleKg: null, summary: 's' });
    expect(toPhotoNote({ useful: true, health: null, summary: 's' })?.health).toBeNull();
  });
});

const note = (over: Partial<PhotoNoteBody & PhotoContext> = {}) => ({
  ...ctx, useful: true, health: 4, issues: [], soil: null, scaleKg: null, summary: 'Fine', ...over,
});

describe('the weekly report', () => {
  const groups = [
    { key: 'crop:1', label: 'Guava', notes: [note({ issues: ['specks'], soil: 'dry' })], before: { verdict: 'steady', summary: 'ok' } },
    { key: 'zone:2', label: 'Okra Field', notes: [note()], before: null },
    { key: 'zone:3', label: 'Forest', notes: [note()], before: null },
  ];

  it('sends compact notes and asks for JSON', () => {
    const r = reportRequest('claude-sonnet-5-5', '2026-11-30', groups);
    expect(r).toMatchObject({ max_tokens: 2500, thinking: { type: 'between_tools' }, output_config: { effort: 'low' } });
    const body = JSON.parse((r.messages[0].content as string).split('\n')[1]);
    expect(body[0]).toEqual({
      key: 'crop:1', label: 'Guava', lastWeek: { verdict: 'steady', summary: 'ok' },
      notes: [{ date: '2026-12-01', what: 'Harvest: Guava', health: 4, issues: ['specks'], soil: 'dry', seen: 'Fine' }],
    });
    expect(body[1].notes[0].issues).toBeUndefined();
    expect(body[1].notes[0].soil).toBeUndefined();
  });

  it('keeps our groups, labels and order; fills gaps safely', () => {
    expect(toReport(null, groups)).toBeNull();
    expect(toReport({ overall: 1 }, groups)).toBeNull();
    expect(toReport({ overall: 'o', groups: 'x' }, groups)).toBeNull();
    const out = toReport({
      overall: 'Good week',
      groups: [
        null,
        { key: 5 },
        { key: 'zone:2', verdict: 'attention', summary: 'Gaps', checks: ['a', 1, 'b', 'c', 'd'] },
        { key: 'crop:1', verdict: 'great', summary: 2, checks: 'x' },
      ],
    }, groups);
    expect(out).toEqual({
      overall: 'Good week',
      groups: [
        { key: 'crop:1', label: 'Guava', verdict: 'steady', summary: '', checks: [] },
        { key: 'zone:2', label: 'Okra Field', verdict: 'attention', summary: 'Gaps', checks: ['a', 'b', 'c'] },
        { key: 'zone:3', label: 'Forest', verdict: 'new', summary: '', checks: [] },
      ],
    });
  });

  it('flags a scale reading that differs from the weight typed in', () => {
    expect(scaleMismatches([
      note({ scaleKg: null }),
      note({ scaleKg: 17.4 }), // within 5%
      note({ scaleKg: 1.937, loggedKg: 2 }), // 63 g but only 3%
      note({ loggedKg: null, scaleKg: 3 }),
      note({ scaleKg: 12 }),
    ])).toEqual(['2026-12-01 Harvest: Guava: scale shows 12 kg, 17 kg was typed in']);
  });
});
