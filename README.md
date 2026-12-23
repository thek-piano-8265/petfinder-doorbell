# Doorbell

**Ring me when she's home.** A fundraising layer for PetFinder.my that asks for money only when an animal has just been adopted.

You see a puppy you can't adopt. You press his bell. Nothing is asked. The day he goes home, the bell rings, the door opens on the news, and you can pass your bell to the animal next door that has waited longest. Puppies ring often. Old dogs hardly ever do. So the animals everyone wants pay for the ones nobody clicks on.

Live site: https://thek-piano-8265.github.io/petfinder-doorbell/  ·  Notebook: https://www.kaggle.com/code/thekpiano/doorbell-ask-only-when-there-is-good-news  ·  Video: https://youtu.be/uXVbnjBBFyA

## Try it in two minutes

1. Open the live site and press Milo's bell. Drop a coin in if you like. It is pretend money.
2. Press **Skip to the day he goes home**. Listen.
3. Pass the bell to Atok, eleven years old, 412 days waiting.
4. Open **Rescuer's desk**, mark an animal as home, and follow the adopter's link. Without that yes, nothing rings.
5. Open **Ask or tell** and drop in a CSV with three columns: donor, date, amount.
6. Open **Try to cheat** and invent some homecomings.

## Run it

There is no build step and no server code. Everything in `site/` is a static file.

```
python -m http.server 8000 -d site        # then open http://127.0.0.1:8000
node --test tests/core.test.mjs           # 18 checks, about a second
python tests/browser_test.py              # the whole flow in a real browser, needs playwright
python tools/build_notebook.py --run      # retrains every model and rewrites site/model/
```

The live site is the contents of `site/`, published to GitHub Pages from the `gh-pages` branch.

To put a bell on any other page:

```html
<script src="https://YOUR-HOST/doorbell.js" data-animal="atok" data-name="Atok" defer></script>
```

## What is inside

| Path | What it does |
|---|---|
| `site/js/core.js` | The engine: tree models, forecast, next door, ledger reader, ask-or-tell rule, homecoming check, unit economics. No page code. |
| `site/js/app.js`, `site/js/bell.js` | The pages, and a bell drawn and played in code |
| `site/doorbell.js` | The one-line add-on |
| `site/model/` | Model files written by the notebook, the 600 test rows that hold JavaScript to the same answers, and every number we quote |
| `notebook/` | Training and validation, start to finish. `doorbell_nb.py` is the source of `doorbell.ipynb`. |
| `tools/make_demo.py` | Writes the simulated street and the simulated donor file |

## The models

| Model | Learned from | Checked on | Result |
|---|---|---|---|
| What will this person give if asked? LightGBM, Tweedie loss, 4 columns, monotone | 95,412 mailed donors | 96,367 donors in the official KDD Cup 1998 test file | $12,959 net against $10,560 for asking everyone, while leaving 30% in peace |
| The same model, untouched | nothing new | 50,083 donors of another charity | Asking the best 40% keeps 76% of all gifts. Sorting by largest gift keeps 69%. |
| Home within 30 days? Still waiting after 100? LightGBM on listing details | 11,537 PetFinder.my listings | five-fold, each listing scored by a model that never saw it | AUC 0.70 and 0.76. Percentages match what happened. |

The rules around the models matter as much. Nobody is asked twice in 30 days. Three unanswered asks and we stop asking. A new list starts on a published average gift per email. A random 10% pilot then corrects it, a little at a time: the average counts for as much as 300 asks.

The public Kaggle run gives the same dollar results, with small shifts elsewhere: largest-gift sort 71% at 40%, and AUC 0.694 for 30 days.

## Limits, plainly

- Donors, rescuers, stories, sponsors and payments in the demo are simulated. Nobody has yet been asked for money by this product.
- The gift model learned from American postal appeals in the 1990s. The second charity suggests the ranking travels. It does not prove that it travels to Malaysia or to email. That is what the 10% pilot is for.
- If a rescuer's true level of giving is half what we assume or less, the model tends towards asking everybody. It rarely loses money, but it stops helping.
- The adoption data says how fast an animal went home up to day 100 and is silent after that.
- The homecoming check catches a rescuer who fakes everything. It misses about 6 in 10 who fake half, and it stops about 1 honest batch in 25. It calls a person. It never accuses.
- One-to-one matching raised gifts by 15% in the field experiment. That interval includes zero, so nothing in our money page depends on it.

## Before this goes live at PetFinder.my

Accounts and email, a payment partner that can split a payment, a sponsor for the match, and a person for perhaps an hour a week to look at paused bells. The one database event it needs, the adoption date, is already recorded.

## Licences

Code: MIT, see `LICENSE`. Text and the simulated data: CC BY 4.0. Fonts: SIL Open Font License 1.1. Photos: CC BY, credited one by one in `CREDITS.md` and on the site's own page.
