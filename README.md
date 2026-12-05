# OraNow

Iskolai órarend, ami egyetlen kérdésre válaszol: **mi van most, mi a következő, és hol?**

Az OraNow a Kiss Noel EDUW-gyűjteményének része, a SubStop, a FirmaDesk és a PriceHunt mellett. Magyar felület az alap, angolra váltható. Telefonra készült, gépen is használható. Nincs fiók kényszer: az órarend a böngészőben marad, és internet nélkül is megnyílik.

## Használat

1. Nyisd meg a nyitóoldalt, majd az **Órarend létrehozása** gombot.
2. A csengetési rend a tipikus magyar 45 perces sablonnal indul (8:00–8:45, 8:55–9:40, …). **Ez sablon, nem hivatalos adat.** Írd át a saját iskoládhoz: nulladik óra, rövidített nap, vagy üres lista.
3. Helyezd el a tantárgyakat. A nevet úgy tároljuk, ahogy beírtad. A szín csak a bal szélen és a pontokon jelenik meg.
4. A **Ma** nézet a valós óra szerint mutatja: óra közben, szünetben, az utolsó óra után, üres induláskor és tanítás nélküli napon.

Alul (telefonon) vagy a bal sávban (800 px-től): Ma, Hét, Szerkesztés. A beállítás a fejlécben van.

## Mit tud

- Ma: most, következő, később, visszaszámláló, terem. Élő óra, Európa/Budapest, a nyári időszámítás nem csúsztatja el a csengetést.
- Heti rács, opcionális szombattal, a hét kezdődhet hétfőn vagy vasárnap.
- Szerkeszthető csengetés és órák, dupla óra, tantárgyszín, megjegyzés.
- A/B hét, és egy második, külön órarend.
- Házi feladat és dolgozat határidővel, a Ma nézeten.
- Egy napra szóló kivétel: elmarad, helyettesítés vagy áthelyezés.
- Világos és sötét téma: követi a rendszert, kézzel felülírható.
- JSON export és import, ellenőrzéssel. Naptárfájl (`.ics`) a következő 12 hétre.
- Emlékeztető a következő óra előtt, amíg az oldal vagy a service worker elérhető. A naptárfájl a megbízható út, ha a telefon bezárja az oldalt.
- Webes alkalmazás-manifest, ikonok, és service worker, hogy a már megnyitott oldal offline is betöltődjön.
- Opcionális fiók és szinkron. Kikapcsolva minden a készüléken marad.

A szinkron egy Cloudflare Worker (`worker/`). Az oldal enélkül is teljes. A worker címe egy helyen van: `js/config.js`, alapból `https://oranow.knoel99-morcik.workers.dev`. A telepítés lépései: `worker/DEPLOY.md`. A tulajdonos telepíti, `npx wrangler deploy` paranccsal, erről a gépről nem megy ki.

## GitHub Pages

A `main` ág gyökeréből szolgálható ki, build nélkül. Az útvonalak relatívak, ezért a `https://xxnoelw.github.io/oranow/` alútvonalon sem törnek el. A `.nojekyll` fájl kell, hogy a Jekyll ne nyúljon a mappákhoz.

A repóban: Settings → Pages → Deploy from branch → `main` → `/ (root)`.

## Fejlesztés

A tiszta idő- és állapotlogika, az import ellenőrzése, a naptárfájl és a worker tesztek:

```bash
node --test
cd worker && npm test
```

## Ami nincs benne

Nincs jegy, chat, és nincs e-KRÉTA-kapcsolat. A megosztási kód titok, csak a létrehozáskor látszik (a szerveren a hash marad). Legfeljebb két órarend és kétféle hét (A/B) van. Az emlékeztető nem ébreszti fel a teljesen bezárt böngészőt.

## English

OraNow is a mobile-first school timetable. It answers what is on now, what is next, and which room. **English is the default language**; Hungarian can be picked with the EN/HU switch, and the choice is remembered. Older saved data that was Hungarian only by default switches to English once. It works fully offline in `localStorage` with no account.

### Planner (`#/planner`)

- **Homework:** what the teacher asked for and the day you have to hand it in. You can tick it off, edit it, or delete it. Late homework is shown first, and handed-in homework folds away.
- **Tests & special days:** a test calendar (tap a day to add a test that day) with a list of coming tests. Below it is a special-days calendar for school trips, school events, days without school and anything else, each with its own colour, plus a list of what's coming. Special days can span several days.
- The Today page shows a notice when today or tomorrow is a special day, and links to the planner from its homework card.

Homework and tests are stored as `dueItems` (`kind: "homework" | "test"`). Special days are `specialDays` (`{ id, title, from, to, kind: "trip" | "event" | "noschool" | "other", note }`) on each timetable. Both are checked on import, synced, and included in the JSON export.

### More

The Hungarian bell schedule is a typical template, not official data, and every time is editable. The app also has:

- A/B weeks and a second timetable.
- An optional sync service on a Cloudflare Worker and D1 database. It uses email and password (hashed with PBKDF2), session tokens, last-write-wins, and view or edit share codes. The owner deploys it from `worker/`.
- An `.ics` calendar download.
- Opt-in browser reminders while the page or service worker is available.
- One-date exceptions.

Static files are served from the root of `main` on GitHub Pages. Asset URLs are relative, so the `/oranow/` subpath works. Run `node --test` for the timetable and planner logic and `npm test` inside `worker/` for the API.
