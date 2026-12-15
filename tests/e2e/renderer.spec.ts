/**
 * Renderer E2E for the v2 surfaces, against the deterministic fixture.
 *
 * The PRD's success metric: in every provider count (1/2/3) the overlay alone
 * shows every selected provider's usage and the PC's CPU/RAM/Disk. jsdom
 * computes no layout, so this is also where wrapping, overflow and the
 * Korean `keep-all` rule are checked in a real engine.
 */
const PROVIDERS = ['Claude', 'Codex', 'Antigravity'] as const;
const COUNTS = [1, 2, 3] as const;

const overlay = (query: string) =>
  browser.url(`/?window=overlay&fixture=e2e&${query}`);
const panel = (query = '') =>
  browser.url(`/?window=panel&fixture=e2e&${query}`);

/** Texts of every element matching `selector`. */
const texts = (selector: string) =>
  browser.execute(
    (css) =>
      Array.from(document.querySelectorAll(css)).map(
        (element) => element.textContent?.trim() ?? '',
      ),
    selector,
  );

describe('CacheBite v2 overlay', () => {
  for (const count of COUNTS) {
    it(`Compact shows all ${count} providers and the host summary in its card`, async () => {
      await overlay(`style=compact&providers=${count}`);
      const capsule = await $('[role="group"][aria-label^="Main limit"]');
      await capsule.waitForDisplayed();
      // Hover opens the card (Style-Compact: "Hover, click, …").
      await $('.stage').moveTo();
      const card = await $('section[aria-label="Usage"]');
      await card.waitForDisplayed();
      const names = await texts('section[aria-label="Usage"] .name');
      expect(names).toEqual(PROVIDERS.slice(0, count));
      for (const label of ['CPU', 'RAM', 'Disk']) {
        await expect(card).toHaveText(expect.stringContaining(label));
      }
    });

    it(`Full shows all ${count} providers and the host footer`, async () => {
      await overlay(`style=full&providers=${count}`);
      const widget = await $('section[aria-label="Usage"]');
      await widget.waitForDisplayed();
      const width = await browser.execute(
        () =>
          document.querySelector<HTMLElement>('.shelf')?.getBoundingClientRect()
            .width ?? 0,
      );
      // Shelf `widthPx`: 220 / 240 / 360.
      expect(width).toBe([220, 240, 360][count - 1]);
      for (const name of PROVIDERS.slice(0, count)) {
        await expect(widget).toHaveText(expect.stringContaining(name));
      }
      await expect(widget).toHaveText(expect.stringContaining('CPU 24%'));
    });
  }

  it('keeps a constant Compact horizontal footprint while displaying the 354 px Island span (52 + 2 + 300)', async () => {
    await overlay('style=compact&providers=3');
    await $('[role="group"][aria-label^="Main limit"]').waitForDisplayed();
    const before = await browser.execute(() => ({
      islandWidth: document.querySelector('.island')!.getBoundingClientRect()
        .width,
      biteLeft: document.querySelector('.bite-hit')!.getBoundingClientRect()
        .left,
    }));
    await $('.stage').moveTo();
    await $('section[aria-label="Usage"]').waitForDisplayed();
    await browser.waitUntil(async () =>
      browser.execute(() => {
        const card = document.querySelector<HTMLElement>(
          'section[aria-label="Usage"]',
        );
        return (
          Boolean(card?.classList.contains('shown')) &&
          Math.round(card!.getBoundingClientRect().width) === 300
        );
      }),
    );
    const after = await browser.execute(() => {
      const island = document.querySelector('.island')!.getBoundingClientRect();
      const bite = document.querySelector('.bite-hit')!.getBoundingClientRect();
      const card = document
        .querySelector('section[aria-label="Usage"]')!
        .getBoundingClientRect();
      return {
        islandWidth: island.width,
        biteLeft: bite.left,
        visibleSpan: Math.round(card.right - bite.left),
      };
    });
    expect(before.islandWidth).toBe(386);
    expect(after.islandWidth).toBe(before.islandWidth);
    expect(after.biteLeft).toBe(before.biteLeft);
    expect(after.visibleSpan).toBe(354);
  });

  it('leaves no space below the stage, which the native fit cannot see', async () => {
    // `fit_overlay` sizes the window from `.stage`. Anything its wrapper adds
    // (an inline-level stage sits on a text baseline, +4 px below it) overflows
    // the window and shows scrollbars in the overlay.
    const gap = () =>
      browser.execute(
        () =>
          document.querySelector('.content')!.getBoundingClientRect().height -
          document.querySelector('.stage')!.getBoundingClientRect().height,
      );
    for (const query of [
      'style=compact&providers=2',
      'style=full&providers=3',
      'style=minimal&providers=1',
    ]) {
      await overlay(query);
      await $('.stage').waitForDisplayed();
      expect(await gap()).toBeLessThan(0.5);
    }
    await overlay('style=compact&providers=2');
    await $('.stage').moveTo();
    await $('section[aria-label="Usage"]').waitForDisplayed();
    expect(await gap()).toBeLessThan(0.5);
  });

  it('dims the capsule number and the Full columns while offline', async () => {
    await overlay('style=compact&providers=3&scenario=offline');
    await $('[role="group"][aria-label^="Main limit"]').waitForDisplayed();
    const capsuleOpacity = await browser.execute(
      () => getComputedStyle(document.querySelector('.head-value')!).opacity,
    );
    expect(capsuleOpacity).toBe('0.45');

    await overlay('style=full&providers=3&scenario=offline');
    await $('section[aria-label="Usage"]').waitForDisplayed();
    const columnOpacity = await browser.execute(() =>
      Array.from(document.querySelectorAll('.column')).map(
        (column) => getComputedStyle(column).opacity,
      ),
    );
    expect(columnOpacity).toEqual(['0.45', '0.45', '0.45']);
  });

  it('starts asleep and checking on first launch', async () => {
    await overlay('style=compact&providers=3&scenario=loading');
    const stage = await $('.stage');
    await stage.waitForDisplayed();
    await expect(stage).toHaveAttribute('data-clip', 'sleep');
    await expect($('.capsule')).toHaveText(
      expect.stringContaining('Checking…'),
    );
  });

  it('Minimal shows Bite in its glow with the % badge past 70 % used', async () => {
    await overlay('style=minimal&providers=3');
    const ambient = await $('.ambient');
    await ambient.waitForDisplayed();
    await expect(ambient).toHaveAttribute('aria-label', 'Bite, warn, 19%');
    const size = await browser.execute(() => {
      const box = document.querySelector('.ambient')!.getBoundingClientRect();
      return [box.width, box.height];
    });
    expect(size).toEqual([240, 120]);
  });

  it('pins Compact capsule and Minimal surface to the top-most provider while the card header still reports tightest', async () => {
    await overlay('style=compact&order=codex,claude');
    const capsule = await $('[role="group"][aria-label^="Main limit"]');
    await capsule.waitForDisplayed();
    await expect(capsule).toHaveText(expect.stringContaining('42%'));
    await expect(capsule).toHaveText(expect.stringContaining('Codex · weekly'));
    await expect($('.stage')).toHaveAttribute('data-clip', 'idle');

    await $('.stage').moveTo();
    const card = await $('section[aria-label="Usage"]');
    await card.waitForDisplayed();
    await expect(card).toHaveText(
      expect.stringContaining('Claude weekly is getting low'),
    );
    expect(await texts('section[aria-label="Usage"] .name')).toEqual([
      'Codex',
      'Claude',
    ]);

    await overlay('style=minimal&order=codex,claude');
    const ambient = await $('.ambient');
    await ambient.waitForDisplayed();
    await expect(ambient).toHaveAttribute('aria-label', 'Bite, idle');
  });

  it('keeps one-line labels on one line and Korean words unbroken', async () => {
    await overlay('style=compact&providers=3&scenario=mixed');
    await $('[role="group"][aria-label^="Main limit"]').waitForDisplayed();
    const layout = await browser.execute(() => {
      const title = document.querySelector<HTMLElement>('.capsule-title')!;
      const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
      return {
        titleLines: Math.round(
          title.getBoundingClientRect().height / lineHeight,
        ),
        wordBreak: getComputedStyle(document.body).wordBreak,
      };
    });
    expect(layout).toEqual({ titleLines: 1, wordBreak: 'keep-all' });
  });

  it('ignores the empty walking buffer on hover and smoothly opens and closes the Compact card', async () => {
    await overlay('style=compact&providers=2');
    const capsule = await $('[role="group"][aria-label^="Main limit"]');
    await capsule.waitForDisplayed();

    const coords = await browser.execute(() => {
      const cell = document
        .querySelector<HTMLElement>('.bite-cell')!
        .getBoundingClientRect();
      const slot = document
        .querySelector<HTMLElement>('.surface-slot')!
        .getBoundingClientRect();
      const cap = document
        .querySelector<HTMLElement>('.capsule')!
        .getBoundingClientRect();
      return {
        bufferX: Math.round(cell.left + 8),
        bufferY: Math.round(cell.top + cell.height / 2),
        overhangX: Math.round(slot.right - 8),
        overhangY: Math.round(slot.top + slot.height / 2),
        capsuleX: Math.round(cap.left + cap.width / 2),
        capsuleY: Math.round(cap.top + cap.height / 2),
      };
    });

    // Empty 32 px walking room to the left of Bite and the empty overhang past
    // the capsule must not open the card.
    await browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ x: coords.bufferX, y: coords.bufferY })
      .perform();
    await browser.pause(120);
    expect(await $('section[aria-label="Usage"]').isExisting()).toBe(false);

    await browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ x: coords.overhangX, y: coords.overhangY })
      .perform();
    await browser.pause(120);
    expect(await $('section[aria-label="Usage"]').isExisting()).toBe(false);

    // Hovering the capsule reveals the card with its `.shown` transition class.
    await browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ x: coords.capsuleX, y: coords.capsuleY })
      .perform();
    const card = await $('section[aria-label="Usage"]');
    await card.waitForDisplayed();
    await browser.waitUntil(
      async () =>
        browser.execute(() => {
          const el = document.querySelector<HTMLElement>(
            'section[aria-label="Usage"]',
          );
          const body = el?.querySelector<HTMLElement>('.card-body');
          return (
            Boolean(el?.classList.contains('morph')) &&
            Boolean(el?.classList.contains('shown')) &&
            Math.round(el!.getBoundingClientRect().width) === 300 &&
            body !== null &&
            getComputedStyle(body).opacity === '1'
          );
        }),
      { timeoutMsg: 'Compact card did not settle to its morphed shown state' },
    );

    // Moving completely away collapses back to the capsule.
    await browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ x: 5, y: 5 })
      .perform();
    await $('[role="group"][aria-label^="Main limit"]').waitForDisplayed({
      timeout: 3_000,
    });
    expect(await $('section[aria-label="Usage"]').isExisting()).toBe(false);
  });

  it('keeps overlay glass dense yet translucent without outer shadow bleed', async () => {
    const inspectGlass = async (selector: string, theme: 'light' | 'dark') =>
      browser.execute(
        (css, mode) => {
          document.documentElement.dataset.theme = mode;
          const surface = document.querySelector(css)!;
          const style = getComputedStyle(surface);
          const pixel = document.createElement('canvas').getContext('2d')!;
          pixel.fillStyle = style.backgroundColor;
          pixel.fillRect(0, 0, 1, 1);
          const shadows =
            style.boxShadow === 'none'
              ? []
              : style.boxShadow
                  .split(/,(?![^(]*\))/)
                  .map((part) => part.trim());
          return {
            alpha: pixel.getImageData(0, 0, 1, 1).data[3],
            outerShadows: shadows.filter((part) => !part.includes('inset')),
          };
        },
        selector,
        theme,
      );

    await overlay('style=compact&providers=3');
    await $('.capsule.glass').waitForDisplayed();
    for (const theme of ['light', 'dark'] as const) {
      const { alpha, outerShadows } = await inspectGlass(
        '.capsule.glass',
        theme,
      );
      expect(alpha).toBeGreaterThanOrEqual(214);
      expect(alpha).toBeLessThan(255);
      expect(outerShadows).toEqual([]);
    }

    await overlay('style=full&providers=3');
    await $('.shelf .glass').waitForDisplayed();
    for (const theme of ['light', 'dark'] as const) {
      const { alpha, outerShadows } = await inspectGlass(
        '.shelf .glass',
        theme,
      );
      expect(alpha).toBeGreaterThanOrEqual(214);
      expect(alpha).toBeLessThan(255);
      expect(outerShadows).toEqual([]);
    }
  });
});

describe('CacheBite v2 popover', () => {
  const states: readonly [string, string, readonly string[]][] = [
    ['providers=1', 'Claude weekly is low', ['Claude']],
    [
      'providers=2&scenario=mixed',
      'Claude weekly is almost out',
      ['Sign in to the Codex CLI', 'codex login'],
    ],
    [
      'providers=3&scenario=mixed',
      'Claude weekly is almost out',
      ['Stale · 41 min', 'No subscription quota on this sign-in.'],
    ],
    ['providers=3&scenario=offline', 'You’re offline', ['Offline']],
    ['providers=3&scenario=loading', 'Checking your limits…', []],
  ];

  for (const [query, title, extras] of states) {
    it(`renders the "${title}" state (${query})`, async () => {
      await panel(query);
      const popover = await $('.popover');
      await popover.waitForDisplayed();
      await expect(popover).toHaveText(expect.stringContaining(title));
      for (const extra of extras) {
        await expect(popover).toHaveText(expect.stringContaining(extra));
      }
      await expect(popover).toHaveText(expect.stringContaining('Disks'));
    });
  }

  it('is 340 wide and keeps its content inside the window', async () => {
    await panel('providers=3');
    await $('.popover').waitForDisplayed();
    const box = await browser.execute(() => {
      const rect = document.querySelector('.popover')!.getBoundingClientRect();
      return { width: rect.width, right: rect.right, view: innerWidth };
    });
    expect(box.width).toBe(340);
    expect(box.right).toBeLessThanOrEqual(box.view);
  });

  // Real-device regression: the panel window measured itself, so a window that
  // was ever short (hidden, mid-DPI change) reported its own short height and
  // stayed at 30–64 px. The content must report its natural height.
  it('measures its natural height even in a window shorter than the content', async () => {
    await panel('providers=3');
    await $('.popover').waitForDisplayed();
    const original = await browser.getWindowSize();
    try {
      await browser.setWindowSize(340, 200);
      const sizes = await browser.execute(() => ({
        content: document.querySelector('.content')!.getBoundingClientRect()
          .height,
        view: innerHeight,
        scrolls:
          document.querySelector('main')!.scrollHeight >
          document.querySelector('main')!.clientHeight,
        scrollsSideways:
          document.querySelector('main')!.scrollWidth >
          document.querySelector('main')!.clientWidth,
      }));
      expect(sizes.content).toBeGreaterThan(500);
      expect(sizes.view).toBeLessThan(sizes.content);
      expect(sizes.scrolls).toBe(true);
      expect(sizes.scrollsSideways).toBe(false);
      await $('button=Settings').click();
      await expect($('.settings')).toExist();
      expect(
        await browser.execute(() => {
          const main = document.querySelector('main')!;
          return main.scrollWidth > main.clientWidth;
        }),
      ).toBe(false);
    } finally {
      await browser.setWindowSize(original.width, original.height);
    }
  });

  it('opens Settings from the gear and comes back', async () => {
    await panel('providers=3');
    await $('button=Settings').click();
    await expect($('.settings')).toHaveText(
      expect.stringContaining('DESKTOP STYLE'),
    );
    await $('button=Providers').click();
    await expect($('[role="switch"][aria-label="Show Antigravity"]')).toExist();
    await $('button=‹ Back').click();
    await expect($('.popover')).toBeDisplayed();
  });

  it('reorders providers in Settings by pointer drag and by Alt + arrow keys', async () => {
    await panel('providers=3');
    await $('button=Settings').click();
    await $('.settings').waitForDisplayed();
    await $('button=Providers').click();
    expect(await texts('.row.provider .text')).toEqual([
      'Claude',
      'Codex',
      'Antigravity',
    ]);

    await $('[data-provider="claude"]').scrollIntoView();
    const [claudeBox, codexBox] = await browser.execute(() =>
      ['claude', 'codex'].map((provider) => {
        const rect = document
          .querySelector<HTMLElement>(`[data-provider="${provider}"]`)!
          .getBoundingClientRect();
        return {
          x: Math.round(rect.left + 18),
          top: Math.round(rect.top),
          midY: Math.round((rect.top + rect.bottom) / 2),
        };
      }),
    );
    await browser
      .action('pointer', { parameters: { pointerType: 'mouse' } })
      .move({ x: codexBox.x, y: codexBox.midY })
      .down({ button: 0 })
      .move({ x: claudeBox.x, y: claudeBox.top + 4, duration: 120 })
      .up({ button: 0 })
      .perform();

    await browser.waitUntil(
      async () =>
        (await texts('.row.provider .text')).join(',') ===
        'Codex,Claude,Antigravity',
      { timeoutMsg: 'Pointer drag did not move Codex above Claude' },
    );

    // Click Antigravity's row text (focuses its handle) and press Alt+ArrowUp twice.
    await $('[data-provider="antigravity"] .text').click();
    const ALT = '\uE00A';
    const ARROW_UP = '\uE013';
    for (const expected of [
      'Codex,Antigravity,Claude',
      'Antigravity,Codex,Claude',
    ]) {
      await browser
        .action('key')
        .down(ALT)
        .down(ARROW_UP)
        .up(ARROW_UP)
        .up(ALT)
        .perform();
      await browser.waitUntil(
        async () => (await texts('.row.provider .text')).join(',') === expected,
        { timeoutMsg: `Alt+ArrowUp did not reorder to ${expected}` },
      );
    }
  });

  it('keeps desktop contents from showing through the panel surface', async () => {
    await panel();
    await $('.popover').waitForDisplayed();
    const backgroundAlpha = async (selector: string, theme: 'light' | 'dark') =>
      browser.execute(
        (css, mode) => {
          document.documentElement.dataset.theme = mode;
          const surface = document.querySelector(css)!;
          const pixel = document.createElement('canvas').getContext('2d')!;
          pixel.fillStyle = getComputedStyle(surface).backgroundColor;
          pixel.fillRect(0, 0, 1, 1);
          return pixel.getImageData(0, 0, 1, 1).data[3];
        },
        selector,
        theme,
      );

    for (const theme of ['light', 'dark'] as const) {
      expect(await backgroundAlpha('.popover', theme)).toBe(255);
    }
    await $('button=Settings').click();
    await $('.settings').waitForDisplayed();
    for (const theme of ['light', 'dark'] as const) {
      expect(await backgroundAlpha('.settings', theme)).toBe(255);
    }
  });

  it('keeps a long Antigravity model group and an available update on clean single lines without overflow', async () => {
    await panel('providers=3&update=available');
    await $('.popover').waitForDisplayed();
    const original = await browser.getWindowSize();
    try {
      await browser.setWindowSize(340, 620);
      await $('button=Settings').click();
      await $('.settings').waitForDisplayed();

      // Choose the long real-world Antigravity group name.
      await $('button=Providers').click();
      await $('.row.link').click();
      await $('button=Claude and GPT models').click();
      await $('.row.link').waitForDisplayed();

      const layout = await browser.execute(() => {
        const main = document.querySelector<HTMLElement>('main')!;
        const groupRow = document.querySelector<HTMLElement>('.row.link')!;
        const groupRowRect = groupRow.getBoundingClientRect();
        const groupRowStyle = getComputedStyle(groupRow);
        const groupInnerRight =
          groupRowRect.right - parseFloat(groupRowStyle.paddingRight);
        const groupChildren = Array.from(groupRow.children).map((child) => {
          const el = child as HTMLElement;
          return {
            right: el.getBoundingClientRect().right,
            overflows: el.scrollWidth > el.clientWidth + 1,
          };
        });

        return {
          mainScrollsSideways: main.scrollWidth > main.clientWidth,
          groupRowScrollsSideways:
            groupRow.scrollWidth > groupRow.clientWidth + 1,
          groupMaxChildRight: Math.max(...groupChildren.map((c) => c.right)),
          groupInnerRight,
          groupChildOverflows: groupChildren.some((c) => c.overflows),
          groupText: groupRow.textContent ?? '',
        };
      });
      await $('button=General').click();
      const update = await browser.execute(() => {
        const updateBtn = document.querySelector<HTMLElement>('button.update')!;
        const updateRow = updateBtn.closest<HTMLElement>('.row')!;
        const updateRect = updateBtn.getBoundingClientRect();
        const updateRowRect = updateRow.getBoundingClientRect();
        const updateRange = document.createRange();
        updateRange.selectNodeContents(updateBtn);
        const updateLines = updateRange.getClientRects().length;
        const main = document.querySelector<HTMLElement>('main')!;
        return {
          mainScrollsSideways: main.scrollWidth > main.clientWidth,
          updateLines,
          updateRight: updateRect.right,
          updateRowRight: updateRowRect.right,
          updateOverflows: updateBtn.scrollWidth > updateBtn.clientWidth + 1,
          updateText: updateBtn.textContent ?? '',
        };
      });

      expect(layout.mainScrollsSideways).toBe(false);
      expect(layout.groupText).toContain('Claude and GPT models');
      expect(layout.groupRowScrollsSideways).toBe(false);
      expect(layout.groupChildOverflows).toBe(false);
      expect(layout.groupMaxChildRight).toBeLessThanOrEqual(
        layout.groupInnerRight + 1,
      );

      expect(update.mainScrollsSideways).toBe(false);
      expect(update.updateText).toBe('Update available — 0.2.0-beta.2');
      expect(update.updateLines).toBe(1);
      expect(update.updateOverflows).toBe(false);
      expect(update.updateRight).toBeLessThanOrEqual(update.updateRowRight + 1);
    } finally {
      await browser.setWindowSize(original.width, original.height);
    }
  });
});
