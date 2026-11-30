import { describe, it, expect } from 'vitest';
import type { ChatToolAction } from '@/hooks/useChat';
import { actionToolName, filterActionsForBot } from '@/lib/agents/toolFilter';
import { CHIEF_OF_STAFF_CARD } from '@/lib/agents/orchestrator';
import { seedOrgChart } from '@/lib/agents/divisions/travel';
import { findBot } from '@/lib/agents/orgChart';

const chart = seedOrgChart();
const flight = findBot(chart, 'flight-agent')!;
const hotel = findBot(chart, 'hotel-agent')!;

const act = (type: ChatToolAction['type']): ChatToolAction => ({ type });

describe('actionToolName', () => {
  it('mappa i tipi azione sui nomi tool KNOWN_TOOLS', () => {
    expect(actionToolName(act('bridge_action'))).toBe('bridge_action');
    expect(actionToolName(act('plan'))).toBe('plan');
    expect(actionToolName(act('complete_reminder'))).toBe('manage_reminder');
    expect(actionToolName(act('remove_reminder'))).toBe('manage_reminder');
    expect(actionToolName(act('web_search'))).toBe('web_search');
    expect(actionToolName(act('open_floating'))).toBe('open_floating');
    expect(actionToolName(act('create_bot'))).toBe('create_bot');
  });

  it('le azioni legacy interne non sono tool (null)', () => {
    expect(actionToolName(act('scene'))).toBeNull();
    expect(actionToolName(act('smart_toggle'))).toBeNull();
    expect(actionToolName(act('speak'))).toBeNull();
    expect(actionToolName(act('delay'))).toBeNull();
  });
});

describe('filterActionsForBot', () => {
  it('Thalia può tutto (chief of staff, accesso completo)', () => {
    const actions = [act('bridge_action'), act('plan'), act('scene'), act('speak')];
    expect(filterActionsForBot(actions, CHIEF_OF_STAFF_CARD)).toEqual(actions);
  });

  it('Flight Agent: tiene web_search/add_event, scarta bridge_action', () => {
    const actions = [act('bridge_action'), act('web_search'), act('add_event'), act('plan')];
    expect(filterActionsForBot(actions, flight).map((a) => a.type)).toEqual([
      'web_search',
      'add_event',
      'plan',
    ]);
  });

  it('Hotel Agent: tiene remember/add_note, scarta plan e bridge_action', () => {
    const actions = [act('plan'), act('remember'), act('add_note'), act('bridge_action')];
    expect(filterActionsForBot(actions, hotel).map((a) => a.type)).toEqual([
      'remember',
      'add_note',
    ]);
  });

  it('le azioni legacy (scene/speak) sono scartate per i bot specialisti', () => {
    const actions = [act('scene'), act('speak'), act('remember')];
    expect(filterActionsForBot(actions, flight).map((a) => a.type)).toEqual(['remember']);
  });

  it('refresh_devices passa sempre (lettura interna innocua)', () => {
    const actions = [act('refresh_devices')];
    expect(filterActionsForBot(actions, hotel)).toEqual(actions);
  });

  it('Einstein: tiene create_bot, Flight Agent lo scarta', () => {
    const einstein = findBot(chart, 'einstein')!;
    expect(einstein.tools).toContain('create_bot');
    const actions = [act('create_bot'), act('web_search')];
    expect(filterActionsForBot(actions, einstein).map((a) => a.type)).toEqual([
      'create_bot',
    ]);
    expect(filterActionsForBot(actions, flight).map((a) => a.type)).toEqual([
      'web_search',
    ]);
  });
});
