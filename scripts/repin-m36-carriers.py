#!/usr/bin/env python3
# scripts/repin-m36-carriers.py — re-points the standing carrier pins to the M36/S1
# ladder (the M34 precedent: the pin's intent preserved, the ladder moved with the
# carriers — app.js v225 · quicknotes.css v53 · i18n-en v121 · i18n.js v174 · the
# lazy i18n-fa.js?v=115 injector · sw.js hibana-v480).
import io, sys

def repin(path, pairs):
    with io.open(path, encoding='utf-8') as f:
        s = f.read()
    n = 0
    for old, new in pairs:
        if old not in s:
            print('MISS  %s: %r' % (path, old[:70]))
            continue
        s = s.replace(old, new)
        n += 1
    with io.open(path, 'w', encoding='utf-8') as f:
        f.write(s)
    print('OK    %s (%d pairs)' % (path, n))

T = 'src/tests/'
M36_NOTE = ' (M36/S1 \u2014 the owner\u2019s all-candidates order\u2019s web half moved the ladder \u2014 app.js v225 + quicknotes.css v53 + i18n-en v121 + i18n.js v174 [the lazy i18n-fa.js?v=115 injector] + whiteboard.html\u2019s notes pane; the pin intent is preserved, the ladder moved with the carriers)'

# ---- board-fold-m29: the i18n carriers + the uniform bump set + the sw pin
repin(T + 'board-fold-m29.test.ts', [
    ("it('board.html carries the bumped carriers (board-page v39, board-bundle v5, chip-render v15, i18n-en v120, i18n.js v173)'",
     "it('board.html carries the bumped carriers (board-page v39, board-bundle v5, chip-render v15, i18n-en v121, i18n.js v174)" + M36_NOTE),
    ("expect(html.includes('/js/i18n-en.js?v=120')).toBe(true)",
     "expect(html.includes('/js/i18n-en.js?v=121')).toBe(true)"),
    ("expect(html.includes('/js/i18n.js?v=173')).toBe(true)",
     "expect(html.includes('/js/i18n.js?v=174')).toBe(true)"),
    ("expect(readPublic('js/i18n.js').includes('/js/i18n-fa.js?v=114')).toBe(true)",
     "expect(readPublic('js/i18n.js').includes('/js/i18n-fa.js?v=115')).toBe(true)"),
    ("it('sw.js is at hibana-v479 with the M34/S1 carrier note (the quick-notes\\u2019 edit + recolor round moved the ladder \u2014 app.js v224 + quicknotes.css v52; the M30/S2 pin intent is preserved, M30/S2 had moved it before; the PREVIOUS chain now keeps v478)'",
     "it('sw.js is at hibana-v480 with the M36/S1 carrier note (the owner\\u2019s all-candidates order\\u2019s web half moved the ladder \u2014 app.js v225 + quicknotes.css v53; the M34/S1 pin intent is preserved, M34/S1 had moved it before; the PREVIOUS chain now keeps v479)" + M36_NOTE),
    ('expect(sw.includes(\'const VERSION = "hibana-v479"\')).toBe(true)',
     'expect(sw.includes(\'const VERSION = "hibana-v480"\')).toBe(true)'),
    ("expect(sw.includes('PREVIOUS: v478 (M30/S2 \\u2014 THE WEB SHARED-CHROME ROUND'))",
     "expect(sw.includes('PREVIOUS: v479 (M34/S1 \\u2014 THE QUICK-NOTES\\u2019 EDIT + RECOLOR ROUND'))"),
])

# ---- delete-sweep-m30: the app.js carrier + the sw pin
repin(T + 'delete-sweep-m30.test.ts', [
    ("it('board.html carries the bumped carriers (app v224, devboard v42, board-page v40, board-bundle v6 \u2014 M34/S1 moved app to v224)'",
     "it('board.html carries the bumped carriers (app v225, devboard v42, board-page v40, board-bundle v6 \u2014 M36/S1 moved app to v225)" + M36_NOTE),
    ("expect(html).toContain('/js/app.js?v=224\"')",
     "expect(html).toContain('/js/app.js?v=225\"')"),
    ("it('sw.js is at hibana-v479 with the M34/S1 carrier note (the quick-notes\\u2019 edit + recolor round moved the ladder \u2014 app.js v224 + quicknotes.css v52; the M30/S2 pin intent is preserved, M30/S2 had moved it before; the PREVIOUS chain now keeps v478)'",
     "it('sw.js is at hibana-v480 with the M36/S1 carrier note (the owner\\u2019s all-candidates order\\u2019s web half moved the ladder \u2014 app.js v225 + quicknotes.css v53; the M34/S1 pin intent is preserved, M34/S1 had moved it before; the PREVIOUS chain now keeps v479)" + M36_NOTE),
    ('expect(sw).toContain(\'const VERSION = "hibana-v479"\')',
     'expect(sw).toContain(\'const VERSION = "hibana-v480"\')'),
])

# ---- task-view-s238: the i18n carriers + the sw pin
repin(T + 'task-view-s238.test.ts', [
    ("expect(html.includes('/js/i18n-en.js?v=120')).toBe(true)",
     "expect(html.includes('/js/i18n-en.js?v=121')).toBe(true)"),
    ("expect(html.includes('/js/i18n.js?v=173')).toBe(true)",
     "expect(html.includes('/js/i18n.js?v=174')).toBe(true)"),
    ("expect(readPublic('js/i18n.js').includes('/js/i18n-fa.js?v=114')).toBe(true)",
     "expect(readPublic('js/i18n.js').includes('/js/i18n-fa.js?v=115')).toBe(true)"),
    ("it('sw.js is at hibana-v479 and the round notes the carrier bumps (M34/S1 \u2014 the quick-notes\\u2019 edit + recolor round: app.js v224 + quicknotes.css v52; the M30/S2 \u2014 the delete-sweep + activity-de-chip round moved the ladder \u2014 app.js v223 + devboard.js v42 + base.css v15 + layout.css v68 + devboard.css v50 + board-bundle v6 + projects-bundle v6; the S238 pin intent is preserved, the ladder moved with the carriers; M29/S1 had moved it before)'",
     "it('sw.js is at hibana-v480 and the round notes the carrier bumps (M36/S1 \u2014 the owner\\u2019s all-candidates order\\u2019s web half: app.js v225 + quicknotes.css v53 + i18n-en v121 + i18n.js v174; the S238 pin intent is preserved, the ladder moved with the carriers; M34/S1 had moved it before)" + M36_NOTE),
    ('expect(sw.includes(\'const VERSION = "hibana-v479"\')).toBe(true)',
     'expect(sw.includes(\'const VERSION = "hibana-v480"\')).toBe(true)'),
])

# ---- focus-mode-s237: the sw pin
repin(T + 'focus-mode-s237.test.ts', [
    ("it('sw.js is at hibana-v479 and the round notes the carrier bumps (M34/S1 \u2014 the quick-notes\\u2019 edit + recolor round: app.js v224 + quicknotes.css v52; the M30/S2 \u2014 the delete-sweep + activity-de-chip round moved the ladder \u2014 app.js v223 + devboard.js v42 + base.css v15 + layout.css v68 + devboard.css v50; the S237 pin intent is preserved, the ladder moved with the carriers; M29/S1 had moved it before)'",
     "it('sw.js is at hibana-v480 and the round notes the carrier bumps (M36/S1 \u2014 the owner\\u2019s all-candidates order\\u2019s web half: app.js v225 + quicknotes.css v53 + i18n-en v121 + i18n.js v174; the S237 pin intent is preserved, the ladder moved with the carriers; M34/S1 had moved it before)" + M36_NOTE),
    ('expect(sw.includes(\'const VERSION = "hibana-v479"\')).toBe(true)',
     'expect(sw.includes(\'const VERSION = "hibana-v480"\')).toBe(true)'),
])

# ---- the sprint-ui family + acceptance-s247: the sw pins (the same M34/S1 shape)
for f in ['sprint-ui-s243.test.ts', 'sprint-ui-s244.test.ts', 'sprint-ui-s245.test.ts', 'sprint-ui-s246.test.ts']:
    repin(T + f, [
        ('const VERSION = "hibana-v479"', 'const VERSION = "hibana-v480"'),
        ('sw.js is at hibana-v479 with the M34/S1 carrier note', 'sw.js is at hibana-v480 with the M36/S1 carrier note'),
    ])

repin(T + 'acceptance-s247.test.ts', [
    ('const VERSION = "hibana-v479"', 'const VERSION = "hibana-v480"'),
    ('sw.js is at hibana-v479 with the M34/S1 carrier note', 'sw.js is at hibana-v480 with the M36/S1 carrier note'),
])
print('done')
