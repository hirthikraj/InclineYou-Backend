/**
 * Programs on a phone: build a template, copy a ready-made one, assign one to a client on fixed days and see the booking,
 * and log a program session from its planned sets. Works as the coach (e2e/coach.ts), with a client per test.
 */
import { expect, test, type Page } from '@playwright/test';

import { api } from './accounts';
import { actAsCoach, applyTemplate, book, createClient, createTemplate, istDate, uniqueName } from './coach';
import { onDesktop } from './helpers';

test.beforeEach(async ({ context, baseURL }, info) => {
  await actAsCoach(context, info.project.name, baseURL!);
});

async function tokenOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
}

type ProgramWire = { name: string; workouts: { exercises: { name?: string; sets: { loadValue: number | null; effortValue: number | null }[] }[] }[] };

test.describe('programs', () => {
  test('a template is built on the phone: named, one day, a workout with planned sets, saved by itself', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Push plan');

    await page.goto('/programs/templates');
    await page.getByRole('button', { name: /^(New template|Write your own from scratch|Write your first plan)$/ }).filter({ visible: true }).first().click();
    const create = page.getByRole('dialog', { name: 'New program template' });
    await create.locator('#np-name').fill(name);
    await create.getByRole('radio', { name: '1 day a week' }).click();
    await create.getByRole('button', { name: '4 wks' }).click();
    await create.getByRole('button', { name: 'Create and start building' }).click();
    await expect(page).toHaveURL(/\/programs\/[0-9a-f-]+$/);
    const templateId = page.url().split('/').at(-1)!;

    // Day 1 → write its workout.
    // A phone opens the day from its row; a desk draws the week as columns, each empty day with "+ Create workout".
    await page.getByRole('button', { name: /^Open Day 1/ })
      .or(page.getByRole('region', { name: 'Day 1' }).getByRole('button', { name: /Create workout/ }))
      .filter({ visible: true }).first().click();
    const workout = page.getByRole('dialog', { name: 'Write a workout' });
    await workout.getByRole('textbox', { name: 'What this workout is called' }).fill('Push A');
    // A phone opens the library from the add bar and closes it with Done; a desk keeps it open beside the workout.
    if (!onDesktop()) await workout.locator('.wkb__addbar').getByRole('button').first().click();
    // The phone's library is its own region; the desk's sits inside the workout dialog, as its left column.
    const library = onDesktop() ? workout.getByRole('complementary', { name: 'The exercise library' }) : page.getByRole('region', { name: 'Add exercises' });
    await library.getByRole('searchbox', { name: 'Search the exercise library' }).fill('bench press');
    await library.locator('button[title="Add Barbell bench press"]').click();
    if (!onDesktop()) await library.getByRole('button', { name: /^Done/ }).click();

    // The exercise's sheet: 3 sets of 10 at 40 kg.
    // The card's name button ("Barbell bench press … 3 sets …"), not the library row still in the DOM behind it.
    if (onDesktop()) {
      // A desk expands the card in place and edits each set on its own row.
      await workout.getByRole('button', { name: 'Expand Barbell bench press' }).click();
      for (const n of [1, 2, 3]) {
        const weight = workout.getByRole('textbox', { name: `Weight for set ${n} of Barbell bench press` });
        await weight.fill('40');
        await weight.press('Enter');
        const reps = workout.getByRole('textbox', { name: `Repetitions for set ${n} of Barbell bench press` });
        await reps.fill('10');
        await reps.press('Enter');
      }
    } else {
      // A phone opens the exercise's sheet, whose Reps and Weight apply to every set.
      await workout.getByRole('button', { name: /^Barbell bench press .*\d+ sets/ }).filter({ visible: true }).first().click();
      const sheet = page.getByRole('dialog', { name: 'Edit Barbell bench press' });
      await sheet.getByRole('textbox', { name: 'Reps' }).fill('10');
      await sheet.getByRole('textbox', { name: 'Reps' }).press('Enter');
      await sheet.getByRole('textbox', { name: 'Weight, kg' }).fill('40');
      await sheet.getByRole('textbox', { name: 'Weight, kg' }).press('Enter');
      await sheet.getByRole('button', { name: 'Done' }).click();
    }
    await workout.getByRole('button', { name: /^Save/ }).click();
    await expect(workout).toBeHidden();

    // No Save button: the builder saves by itself.
    await expect(page.getByText(/^saved/).filter({ visible: true }).first()).toBeVisible();

    const saved = await api<ProgramWire>(`/v1/programs/${templateId}`, { token });
    expect(saved.name).toBe(name);
    const sets = saved.workouts[0].exercises[0].sets;
    expect(sets).toHaveLength(3);
    for (const s of sets) {
      expect(s.loadValue).toBe(40);
      expect(s.effortValue).toBe(10);
    }
  });

  test('a ready-made program is copied into the trainer’s templates', async ({ page }) => {
    await page.goto('/programs/certified');
    const copy = page.getByRole('button', { name: /^Copy .+ to my templates$/ }).first();
    const label = (await copy.getAttribute('aria-label'))!;
    const source = label.replace(/^Copy /, '').replace(/ to my templates$/, '');
    await copy.click();
    await expect(page).toHaveURL(/\/programs\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`${source} (copy)`);
  });

  test('a template assigned on fixed days books the client, and the booking shows on Schedule', async ({ page }) => {
    const token = await tokenOf(page);
    const client = uniqueName('Neha');
    await createClient(token, client);
    const templateId = await createTemplate(token, { name: uniqueName('Strength'), days: 1, weeks: 4 });
    const tomorrow = istDate(1);

    await page.goto(`/programs/${templateId}`);
    await page.getByRole('button', { name: 'Assign', exact: true }).filter({ visible: true }).first().click();
    const panel = page.getByRole('complementary', { name: /^Assign / });
    await panel.getByRole('searchbox', { name: 'Find a client' }).or(panel.getByRole('textbox', { name: 'Find a client' })).fill(client.split(' ').at(-1)!);
    await panel.locator('button.rowpick', { hasText: client }).click();
    await panel.getByRole('radio', { name: 'Fixed days and times' }).or(panel.getByRole('button', { name: 'Fixed days and times' })).first().click();
    await panel.getByRole('button', { name: tomorrow.short, exact: true }).first().click();
    await panel.getByRole('button', { name: `Assign to ${client}` }).click();
    await expect(page.getByText(`Assigned to ${client}`)).toBeVisible();

    // Tomorrow's day on Schedule has the client's session, at the default 6:00 AM.
    await page.goto(`/schedule?view=day&d=${tomorrow.iso}`);
    await expect(page.getByRole('button', { name: new RegExp(`^${client}, 6:00 AM`) })).toBeVisible();
  });

  test('a program session opens with its planned sets, and one tap logs a planned set', async ({ page }) => {
    const token = await tokenOf(page);
    const clientId = await createClient(token, uniqueName('Arjun'));
    await applyTemplate(token, await createTemplate(token, { name: uniqueName('Bench'), days: 1, weeks: 4, load: 40, reps: 10, sets: 2 }), clientId);
    // Booked with no workout named: the server gives it the client's next program workout.
    const sessionId = await book(token, clientId, -5);

    await page.goto(`/sessions/${sessionId}/log`);
    await page.getByRole('button', { name: 'Start the log' }).click();
    // The console (5 Dec 2026) puts set 1 in focus with the plan's numbers offered in its steppers; set 2 waits below.
    const row1 = page.locator('li[data-set="1"]');
    await expect(row1).toHaveAttribute('data-state', 'active');
    await expect(row1.getByRole('textbox', { name: 'Weight · kg' })).toHaveValue('40');
    await expect(row1.getByRole('textbox', { name: 'Reps' })).toHaveValue('10');
    await expect(page.locator('li[data-set="2"]')).toHaveAttribute('data-state', 'pending');

    await row1.getByRole('button', { name: 'Done · set 1' }).click();
    await expect(row1).toHaveAttribute('data-state', 'done');
    await expect(row1).toContainText('40 kg × 10');
    await expect(page.getByTestId('set-summary')).toContainText('1 of 2 sets');
  });

  test('a client on a 2-day plan can be re-assigned a 3-day template on fixed days', async ({ page }) => {
    const token = await tokenOf(page);
    const client = uniqueName('Pooja');
    const clientId = await createClient(token, client);
    await applyTemplate(token, await createTemplate(token, { name: uniqueName('Two day'), days: 2 }), clientId);
    const threeDay = await createTemplate(token, { name: uniqueName('Three day'), days: 3 });

    await page.goto(`/programs/${threeDay}`);
    await page.getByRole('button', { name: 'Assign', exact: true }).filter({ visible: true }).first().click();
    const panel = page.getByRole('complementary', { name: /^Assign / });
    await panel.getByRole('searchbox', { name: 'Find a client' }).or(panel.getByRole('textbox', { name: 'Find a client' })).fill(client.split(' ').at(-1)!);
    await panel.locator('button.rowpick', { hasText: client }).click();
    await panel.getByRole('radio', { name: 'Fixed days and times' }).or(panel.getByRole('button', { name: 'Fixed days and times' })).first().click();
    await panel.getByRole('button', { name: `Assign to ${client}` }).click();
    // Refused before 30 Nov 2026: "Their program has 2 days a week; programDay 3 is past that." (lib/programs/api.ts postApply)
    await expect(page.getByText(`Assigned to ${client}`)).toBeVisible();

    // Their week is now the three-day plan's: three standing slots, one per plan day.
    type Row = { id: string; slots: { programDay: number | null }[]; program: { days: number } | null };
    const summary = await api<{ items: Row[] }>('/v1/clients?view=summary', { token });
    const row = summary.items.find((c) => c.id === clientId)!;
    expect(row.program?.days).toBe(3);
    expect(row.slots.map((s) => s.programDay).sort()).toEqual([1, 2, 3]);
  });
});
