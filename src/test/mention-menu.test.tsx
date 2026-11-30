// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import MentionMenu from '../components/nova/MentionMenu';
import { addressableBots } from '../lib/agents/orchestrator';
import { FLIGHT_AGENT, seedOrgChart } from '../lib/agents/divisions/travel';

afterEach(() => cleanup());

/** Bot indirizzabili reali: [Thalia, Einstein, Chief Viaggi, Flight, Hotel]. */
const BOTS = addressableBots(seedOrgChart());

function renderMenu(props: Partial<React.ComponentProps<typeof MentionMenu>> = {}) {
  const onSelect = vi.fn();
  const onSelectAll = vi.fn();
  const onClose = vi.fn();
  render(
    <MentionMenu
      bots={BOTS}
      query=""
      highlightedIndex={0}
      onSelect={onSelect}
      onSelectAll={onSelectAll}
      onClose={onClose}
      {...props}
    />,
  );
  return { onSelect, onSelectAll, onClose };
}

describe('MentionMenu', () => {
  it('query vuota: voce Tutti + tutti i bot con ruolo', () => {
    renderMenu();
    expect(screen.getByText('Tutti i bot')).toBeTruthy();
    expect(screen.getByText('Thalia')).toBeTruthy();
    expect(screen.getByText('Flight Agent')).toBeTruthy();
    expect(screen.getByText('Hotel Agent')).toBeTruthy();
    expect(screen.getByText('Chief of Staff')).toBeTruthy();
    expect(screen.getByText('Chief Viaggi')).toBeTruthy();
  });

  it('click su una voce chiama onSelect con quel bot', () => {
    const { onSelect } = renderMenu();
    fireEvent.click(screen.getByText('Flight Agent'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(FLIGHT_AGENT);
  });

  it('click su "Tutti i bot" chiama onSelectAll', () => {
    const { onSelectAll, onSelect } = renderMenu();
    fireEvent.click(screen.getByText('Tutti i bot'));
    expect(onSelectAll).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('query "Fl": solo Flight Agent, niente voce Tutti', () => {
    renderMenu({ query: 'Fl' });
    expect(screen.getByText('Flight Agent')).toBeTruthy();
    expect(screen.queryByText('Tutti i bot')).toBeNull();
    expect(screen.queryByText('Thalia')).toBeNull();
  });

  it('la riga evidenziata ha aria-selected=true', () => {
    renderMenu({ highlightedIndex: 2 });
    const options = screen.getAllByRole('option');
    expect(options[2].getAttribute('aria-selected')).toBe('true');
    expect(options[1].getAttribute('aria-selected')).toBe('false');
  });

  it('nessun match: nota "Nessun bot trovato", niente crash', () => {
    renderMenu({ query: 'zzz' });
    expect(screen.getByText(/Nessun bot trovato/)).toBeTruthy();
  });
});
