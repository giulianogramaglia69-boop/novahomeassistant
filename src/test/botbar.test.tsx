// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import BotBar from '@/components/nova/BotBar';
import type { BotCard } from '@/lib/agents/orgChart';

afterEach(() => cleanup());

function botCard(overrides: Partial<BotCard> & Pick<BotCard, 'id' | 'name'>): BotCard {
  return {
    role: 'bot',
    divisionId: 'core',
    canDo: [],
    cantDo: [],
    tools: [],
    keywords: [],
    systemPrompt: '',
    ...overrides,
  };
}

const BOTS: BotCard[] = [
  botCard({ id: 'thalia', name: 'Thalia', role: 'chief', icon: { name: 'crown', color: '#F59E0B' } }),
  botCard({ id: 'einstein', name: 'Einstein', icon: { name: 'brain', color: '#8B5CF6' } }),
  botCard({ id: 'flight-agent', name: 'Flight Agent', icon: { name: 'plane', color: '#0EA5E9' } }),
  // Senza icona: deve usare il fallback generico senza crash.
  botCard({ id: 'senza-icona', name: 'Senza Icona' }),
];

describe('BotBar', () => {
  it('renderizza tutti i bot passati via props', () => {
    render(<BotBar bots={BOTS} onSelect={vi.fn()} />);
    for (const bot of BOTS) {
      expect(screen.getByRole('button', { name: bot.name })).toBeTruthy();
    }
    expect(screen.getAllByRole('button')).toHaveLength(BOTS.length);
  });

  it('click su un bot chiama onSelect con quel bot', () => {
    const onSelect = vi.fn();
    render(<BotBar bots={BOTS} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Flight Agent' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(BOTS[2]);
    fireEvent.click(screen.getByRole('button', { name: 'Thalia' }));
    expect(onSelect).toHaveBeenCalledWith(BOTS[0]);
  });

  it('lo stato attivo è visibile per activeBotId (anello + nome in grassetto)', () => {
    render(<BotBar bots={BOTS} activeBotId="einstein" onSelect={vi.fn()} />);
    const activeBtn = screen.getByRole('button', { name: 'Einstein' });
    const inactiveBtn = screen.getByRole('button', { name: 'Thalia' });
    expect(activeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(inactiveBtn.getAttribute('aria-pressed')).toBe('false');
    // Anello: ring-2 sull'avatar del bot attivo, con il suo colore via style.
    const activeAvatar = activeBtn.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(activeAvatar.className).toContain('ring-2');
    expect(activeAvatar.style.backgroundColor).toBe('rgb(139, 92, 246)');
    // Nome in grassetto per l'attivo, normale per gli altri.
    expect(activeBtn.querySelector('span:last-child')?.className).toContain('font-bold');
    expect(inactiveBtn.querySelector('span:last-child')?.className).not.toContain('font-bold');
  });

  it('la chip Tutti (se onSelectAll passata) chiama onSelectAll', () => {
    const onSelectAll = vi.fn();
    render(<BotBar bots={BOTS} onSelect={vi.fn()} onSelectAll={onSelectAll} />);
    const all = screen.getByRole('button', { name: 'Tutti i bot' });
    expect(all).toBeTruthy();
    fireEvent.click(all);
    expect(onSelectAll).toHaveBeenCalledTimes(1);
  });

  it('senza onSelectAll la chip Tutti non c’è', () => {
    render(<BotBar bots={BOTS} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Tutti i bot' })).toBeNull();
  });

  it('la barra non ha larghezza fissa che sfori: classi di scroll presenti', () => {
    const { container } = render(<BotBar bots={BOTS} onSelect={vi.fn()} onSelectAll={vi.fn()} />);
    const bar = container.querySelector('[data-testid="bot-bar"]') as HTMLElement;
    expect(bar).toBeTruthy();
    // Scroll orizzontale fluido, contenitore vincolato alla larghezza
    // disponibile: niente larghezze fisse in px, niente overflow pagina.
    expect(bar.className).toContain('overflow-x-auto');
    expect(bar.className).toContain('w-full');
    expect(bar.className).toContain('max-w-full');
    expect(bar.className).not.toMatch(/\bw-\[\d+px\]/);
    // Touch target minimo 44px su ogni bottone.
    for (const btn of screen.getAllByRole('button')) {
      expect(btn.className).toContain('min-h-[44px]');
      expect(btn.className).toContain('min-w-[44px]');
    }
  });

  it('il colore dell’avatar arriva dallo style inline, non da classi dinamiche', () => {
    render(<BotBar bots={BOTS} onSelect={vi.fn()} />);
    const thaliaBtn = screen.getByRole('button', { name: 'Thalia' });
    const avatar = thaliaBtn.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(avatar.style.backgroundColor).toBe('rgb(245, 158, 11)');
    expect(avatar.className).not.toMatch(/bg-#[0-9a-fA-F]+/);
  });
});

describe('BotBar — eliminazione bot creati', () => {
  const CUSTOM = botCard({ id: 'meteo-bot', name: 'Meteo Bot', icon: { name: 'bot', color: '#64748B' } });
  const ALL = [...BOTS, CUSTOM];

  it('senza onDeleteBot non c’è nessuna ×', () => {
    render(<BotBar bots={ALL} onSelect={vi.fn()} deletableBotIds={new Set(['meteo-bot'])} />);
    expect(screen.queryByRole('button', { name: /Elimina bot/ })).toBeNull();
  });

  it('la × c’è solo per i bot eliminabili, mai per Thalia e i bot di default', () => {
    render(
      <BotBar
        bots={ALL}
        onSelect={vi.fn()}
        deletableBotIds={new Set(['meteo-bot'])}
        onDeleteBot={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Elimina bot Meteo Bot' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Elimina bot Thalia' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Elimina bot Flight Agent' })).toBeNull();
  });

  it('primo tap arma la conferma, secondo tap chiama onDeleteBot con quel bot', () => {
    const onDeleteBot = vi.fn();
    render(
      <BotBar
        bots={ALL}
        onSelect={vi.fn()}
        deletableBotIds={new Set(['meteo-bot'])}
        onDeleteBot={onDeleteBot}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Elimina bot Meteo Bot' }));
    expect(onDeleteBot).not.toHaveBeenCalled();
    // Ora la × è diventata la conferma: secondo tap elimina davvero.
    fireEvent.click(screen.getByRole('button', { name: 'Conferma eliminazione di Meteo Bot' }));
    expect(onDeleteBot).toHaveBeenCalledTimes(1);
    expect(onDeleteBot).toHaveBeenCalledWith(CUSTOM);
  });

  it('tap sul bot disarma la conferma armata', () => {
    const onDeleteBot = vi.fn();
    render(
      <BotBar
        bots={ALL}
        onSelect={vi.fn()}
        deletableBotIds={new Set(['meteo-bot'])}
        onDeleteBot={onDeleteBot}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Elimina bot Meteo Bot' }));
    expect(screen.getByRole('button', { name: 'Conferma eliminazione di Meteo Bot' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Meteo Bot' }));
    expect(screen.queryByRole('button', { name: 'Conferma eliminazione di Meteo Bot' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Elimina bot Meteo Bot' })).toBeTruthy();
    expect(onDeleteBot).not.toHaveBeenCalled();
  });
});
