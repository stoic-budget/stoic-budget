// @vitest-environment jsdom
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StorageTag, TagListItem } from '@/app/lib/contracts';
import { getQueryClient, resetQueryClient } from '@/app/lib/query-client';
import { queryKeys } from '@/app/lib/query-keys';
import { apiResponse } from '@/app/test/api-response';
import { storageFileDetails } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import '@/app/components/dashboard/test-setup';
import { ReceiptTagsField, StatementTagsField } from './RecordTagsField';
import { TagPicker } from './TagPicker';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), patch: vi.fn(), post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

const listItem = (id: string, name: string): TagListItem => ({
  id,
  name,
  color: null,
  description: null,
  tagDate: null,
  usageCount: 0,
});
const project = listItem('tag-project', 'Project Alpha');
const trip = listItem('tag-trip', 'Summer Trip');
const move = listItem('tag-move', 'Office Move');
const asTag = ({ id, name, color }: TagListItem): StorageTag => ({ id, name, color });

function serveTags(
  extra: (url: string) => unknown = () => undefined,
  tags: TagListItem[] = [trip, project],
) {
  api.get.mockImplementation((url: string) => {
    if (url === '/tags') return Promise.resolve(apiResponse(tags));
    const data = extra(url);
    return data === undefined
      ? Promise.reject(new Error(`Unexpected GET ${url}`))
      : Promise.resolve(apiResponse(data));
  });
}

describe('TagPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serveTags();
  });

  it('shows the attached tags and lists every tag in the drawer, attached ones checked', async () => {
    renderWithQuery(<TagPicker value={[asTag(trip)]} onChange={vi.fn()} />);

    expect(screen.getByText(trip.name)).toBeInTheDocument();
    // The chip leads with the tag icon, like the Tag column and the Tags page.
    expect(
      screen.getByText(trip.name).closest('.seneca-tag-picker__chip')?.querySelector('[data-icon="tag"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));

    const drawer = await screen.findByRole('presentation');
    expect(await within(drawer).findByRole('button', { name: project.name })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(drawer).getByRole('button', { name: trip.name })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('toggles tags from the drawer and removes them from the chips', async () => {
    const onChange = vi.fn();
    renderWithQuery(<TagPicker value={[asTag(trip)]} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: `Remove ${trip.name}` }));
    expect(onChange).toHaveBeenLastCalledWith([]);

    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const drawer = await screen.findByRole('presentation');
    fireEvent.click(await within(drawer).findByRole('button', { name: project.name }));
    expect(onChange).toHaveBeenLastCalledWith([asTag(trip), asTag(project)]);

    fireEvent.click(within(drawer).getByRole('button', { name: trip.name }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('marks a private tag with a lock, and leaves private tags out of a shared record', async () => {
    const habit = { ...listItem('tag-habit', 'Example Habit'), isPrivate: true };
    serveTags(undefined, [trip, project, habit]);
    const { unmount } = renderWithQuery(
      <TagPicker value={[{ ...asTag(habit), isPrivate: true }]} onChange={vi.fn()} />,
    );
    expect(screen.getByLabelText('Only for me')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const drawer = await screen.findByRole('presentation');
    expect(await within(drawer).findByRole('button', { name: /Example Habit/ })).toBeInTheDocument();
    unmount();

    renderWithQuery(<TagPicker sharedOnly value={[]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const sharedDrawer = await screen.findByRole('presentation');
    await within(sharedDrawer).findByRole('button', { name: project.name });
    expect(within(sharedDrawer).queryByRole('button', { name: /Example Habit/ })).toBeNull();
  });

  it('filters the drawer by the search', async () => {
    renderWithQuery(<TagPicker value={[]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const drawer = await screen.findByRole('presentation');
    await within(drawer).findByRole('button', { name: project.name });

    fireEvent.change(within(drawer).getByPlaceholderText('Search tags'), {
      target: { value: 'summer' },
    });
    expect(within(drawer).queryByRole('button', { name: project.name })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: trip.name })).toBeInTheDocument();

    fireEvent.change(within(drawer).getByPlaceholderText('Search tags'), {
      target: { value: 'nothing like it' },
    });
    expect(within(drawer).getByText('No tags match the search')).toBeInTheDocument();
  });

  it('says there are no tags yet and attaches a tag created from the drawer', async () => {
    const created = asTag(listItem('tag-new', 'Office Move'));
    serveTags(undefined, []);
    api.post.mockResolvedValue(apiResponse({ ...created, description: null, tagDate: null }));
    const onChange = vi.fn();
    renderWithQuery(<TagPicker value={[]} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const drawer = await screen.findByRole('presentation');
    expect(await within(drawer).findByText('No tags yet')).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Create a new tag' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: created.name } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([created]));
  });
});

describe('ReceiptTagsField', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serveTags(url => (url === '/receipts/rcpt-1/tags' ? [asTag(trip)] : undefined));
    api.put.mockResolvedValue(apiResponse([asTag(trip), asTag(project)]));
  });

  it('loads the receipt tags and saves the whole new set with PUT', async () => {
    renderWithQuery(<ReceiptTagsField receiptId="rcpt-1" />);

    expect(await screen.findByText(trip.name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const drawer = await screen.findByRole('presentation');
    fireEvent.click(await within(drawer).findByRole('button', { name: project.name }));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/receipts/rcpt-1/tags', {
        tagIds: [trip.id, project.id],
      }),
    );
  });
});

describe('StatementTagsField', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.patch.mockResolvedValue(apiResponse({}));
  });

  it('saves a removal with PATCH on the storage file', async () => {
    serveTags(url =>
      url === '/storage/files/stmt-1' ? storageFileDetails('stmt-1', [asTag(trip)]) : undefined,
    );
    renderWithQuery(<StatementTagsField statementId="stmt-1" />);

    fireEvent.click(await screen.findByRole('button', { name: `Remove ${trip.name}` }));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/storage/files/stmt-1/tags', { tagIds: [] }),
    );
  });

  describe('while saves are on their way', () => {
    const url = '/storage/files/stmt-1/tags';
    let stored: StorageTag[];
    let saves: { finish: () => void; fail: () => void }[];

    beforeEach(() => {
      resetQueryClient();
      stored = [];
      saves = [];
      serveTags(path =>
        path === '/storage/files/stmt-1' ? storageFileDetails('stmt-1', stored) : undefined,
      );
      api.patch.mockImplementation(
        (_url: string, body: { tagIds: string[] }) =>
          new Promise((resolve, reject) => {
            saves.push({
              finish: () => {
                stored = [trip, project, move]
                  .filter(tag => body.tagIds.includes(tag.id))
                  .map(asTag);
                resolve(apiResponse({}));
              },
              fail: () => reject(new Error('offline')),
            });
          }),
      );
    });

    async function openDrawer(): Promise<HTMLElement> {
      renderWithQuery(<StatementTagsField statementId="stmt-1" />, { client: getQueryClient() });
      const add = screen.getByRole('button', { name: 'Add tag' });
      await waitFor(() => expect(add).toBeEnabled());
      fireEvent.click(add);
      return screen.findByRole('presentation');
    }

    async function pick(drawer: HTMLElement, { name }: TagListItem): Promise<void> {
      fireEvent.click(await within(drawer).findByRole('button', { name }));
      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name })).toHaveAttribute(
          'aria-pressed',
          'true',
        ),
      );
    }

    async function pickBoth(): Promise<HTMLElement> {
      const drawer = await openDrawer();
      await pick(drawer, trip);
      await pick(drawer, project);
      return drawer;
    }

    it('keeps the second tag ticked when the first save lands, and saves in order', async () => {
      const documents = queryKeys.statements({ workspaceId: 'w1', params: {} });
      getQueryClient().setQueryData(documents, []);
      const drawer = await pickBoth();
      const ticked = (name: string) => within(drawer).getByRole('button', { name });

      expect(api.patch.mock.calls).toEqual([[url, { tagIds: [trip.id] }]]);
      await act(async () => saves[0].finish());
      await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
      expect(api.patch).toHaveBeenLastCalledWith(url, { tagIds: [trip.id, project.id] });
      expect(ticked(project.name)).toHaveAttribute('aria-pressed', 'true');
      expect(getQueryClient().getQueryState(documents)?.isInvalidated).toBe(false);

      await act(async () => saves[1].finish());
      // The Tag column of the documents list is asked again, not shown from memory.
      await waitFor(() =>
        expect(getQueryClient().getQueryState(documents)?.isInvalidated).toBe(true),
      );
      expect(ticked(trip.name)).toHaveAttribute('aria-pressed', 'true');
      expect(ticked(project.name)).toHaveAttribute('aria-pressed', 'true');
    });

    it.each([
      { why: 'the server is down', online: true },
      { why: 'the browser is offline', online: false },
    ])('unticks every tag that was never saved when $why', async ({ online }) => {
      const drawer = await pickBoth();
      api.get.mockRejectedValue(new Error('offline'));
      onlineManager.setOnline(online);
      try {
        await act(async () => saves[0].fail());
        await waitFor(() => expect(saves).toHaveLength(2));
        await act(async () => saves[1].fail());

        for (const { name } of [trip, project]) {
          await waitFor(() =>
            expect(within(drawer).getByRole('button', { name })).toHaveAttribute(
              'aria-pressed',
              'false',
            ),
          );
        }
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it('keeps a tag created from the drawer when another is ticked before it is saved', async () => {
      api.post.mockResolvedValue(apiResponse(move));
      const drawer = await openDrawer();
      fireEvent.click(await within(drawer).findByRole('button', { name: 'Create a new tag' }));
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: move.name } });
      const reads = () =>
        api.get.mock.calls.filter(([path]) => path === '/storage/files/stmt-1').length;
      const before = reads();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      // Creating a tag reads the document again, and the answer does not have the new tag yet.
      await waitFor(() => expect(saves).toHaveLength(1));
      await waitFor(() => expect(reads()).toBeGreaterThan(before));
      await waitFor(() =>
        expect(getQueryClient().isFetching({ queryKey: queryKeys.tags('w1') })).toBe(0),
      );
      expect(screen.getByText(move.name)).toBeInTheDocument();

      fireEvent.click(within(drawer).getByRole('button', { name: project.name }));
      await act(async () => saves[0].finish());
      await waitFor(() => expect(saves).toHaveLength(2));
      expect(api.patch).toHaveBeenLastCalledWith(url, { tagIds: [move.id, project.id] });
    });

    it('unticks what was never saved when the field was mounted again between two ticks', async () => {
      await pick(await openDrawer(), trip);
      cleanup();
      const drawer = await openDrawer();
      await pick(drawer, project);

      api.get.mockRejectedValue(new Error('offline'));
      await act(async () => saves[0].fail());
      await waitFor(() => expect(saves).toHaveLength(2));
      await act(async () => saves[1].fail());
      for (const { name } of [trip, project]) {
        await waitFor(() =>
          expect(within(drawer).getByRole('button', { name })).toHaveAttribute(
            'aria-pressed',
            'false',
          ),
        );
      }
    });

    it('keeps both tags when the second is clicked before the first is drawn', async () => {
      const drawer = await openDrawer();
      const [first, second] = await Promise.all(
        [trip, project].map(({ name }) => within(drawer).findByRole('button', { name })),
      );
      act(() => {
        first.click();
        second.click();
      });

      await waitFor(() => expect(saves).toHaveLength(1));
      await act(async () => saves[0].finish());
      await waitFor(() => expect(saves).toHaveLength(2));
      expect(api.patch).toHaveBeenLastCalledWith(url, { tagIds: [trip.id, project.id] });
    });

    it.each([
      { when: 'before', saved: false },
      { when: 'after', saved: true },
    ])('keeps a tag ticked while a new one is being created, answered $when its save', async ({
      saved,
    }) => {
      let create = () => {};
      api.post.mockReturnValue(
        new Promise(resolve => {
          create = () => resolve(apiResponse(move));
        }),
      );
      const drawer = await openDrawer();
      fireEvent.click(await within(drawer).findByRole('button', { name: 'Create a new tag' }));
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: move.name } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.click(within(drawer).getByText(project.name));
      await waitFor(() => expect(saves).toHaveLength(1));

      if (saved) {
        await act(async () => saves[0].finish());
        await waitFor(() => expect(getQueryClient().isMutating()).toBe(0));
        await act(async () => create());
      } else {
        await act(async () => create());
        await act(async () => saves[0].finish());
      }
      await waitFor(() => expect(saves).toHaveLength(2));
      expect(api.patch).toHaveBeenLastCalledWith(url, { tagIds: [project.id, move.id] });
    });

    it('offers no change while the tags the document has are unknown', async () => {
      api.get.mockRejectedValue(new Error('offline'));
      const client = getQueryClient();
      client.setDefaultOptions({ queries: { retry: false } });
      renderWithQuery(<StatementTagsField statementId="stmt-1" />, { client });

      await waitFor(() =>
        expect(client.getQueryCache().getAll().some(({ state }) => state.status === 'error')).toBe(
          true,
        ),
      );
      expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    });

    it('shows the last saved set, not an older read, when the last save fails', async () => {
      const drawer = await pickBoth();
      let answer = () => {};
      api.get.mockReturnValueOnce(
        new Promise(resolve => {
          answer = () => resolve(apiResponse(storageFileDetails('stmt-1', [])));
        }),
      );
      void getQueryClient().refetchQueries({
        predicate: ({ queryKey }) => queryKey.includes('stmt-1'),
      });
      await act(async () => saves[0].finish());
      await act(async () => answer());
      await waitFor(() => expect(saves).toHaveLength(2));
      api.get.mockRejectedValue(new Error('offline'));
      await act(async () => saves[1].fail());

      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name: project.name })).toHaveAttribute(
          'aria-pressed',
          'false',
        ),
      );
      expect(within(drawer).getByRole('button', { name: trip.name })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it("falls back to the server's set when the last save fails", async () => {
      const drawer = await pickBoth();

      await act(async () => saves[0].finish());
      await waitFor(() => expect(saves).toHaveLength(2));
      await act(async () => saves[1].fail());

      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name: project.name })).toHaveAttribute(
          'aria-pressed',
          'false',
        ),
      );
      expect(within(drawer).getByRole('button', { name: trip.name })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(toast.error).toHaveBeenCalledTimes(1);
    });
  });
});
