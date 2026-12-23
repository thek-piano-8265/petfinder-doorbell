# %% [markdown]
# # Doorbell: ask only when there is good news, and only if asking is worth it
#
# **The product.** Tap a bell on a PetFinder.my listing: "ring me when she's home". Nothing is asked until the animal is adopted. Then the bell rings, you see the news, and you can pass the bell on to the animal next door that has waited longest. Puppies go home fast, so they ring often. Old dogs rarely do. The easy animals end up paying for the hard ones.
#
# **What needs a model.** Two decisions, both made in the visitor's or rescuer's browser:
#
# 1. **Ask, or just share the news?** Every request burns some goodwill. We predict what a person is likely to give from four things any rescuer's spreadsheet already has, and stay quiet when the answer is less than the price of asking.
# 2. **When will the bell ring?** We forecast who goes home within 30 days. That chooses who is behind the next door, tells a rescuer how many bells to expect, and flags homecomings that look invented.
#
# **What is real here and what is not.** All validation below is on real, public, historic data: 191,779 mailed donors, a 50,083-person randomised field experiment run by a different charity, and 11,537 PetFinder.my listings. The app's donors, rescuers and payments are simulated, and nothing below is a forecast that a pilot has already confirmed.
#
# The notebook runs end to end on a CPU in a few minutes and writes the exact JSON files that the live site loads.

# %%
import io, json, os, glob, zipfile, urllib.request, warnings
import numpy as np, pandas as pd, matplotlib.pyplot as plt, lightgbm as lgb
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, brier_score_loss
from sklearn.model_selection import KFold, GroupKFold
warnings.filterwarnings("ignore")
SEED = 7; rng = np.random.default_rng(SEED); R = {}          # R collects every number quoted in the writeup
OUT = os.environ.get("DOORBELL_OUT", "model_out"); os.makedirs(OUT, exist_ok=True)
CACHE = os.environ.get("DOORBELL_DATA", "data_cache"); os.makedirs(CACHE, exist_ok=True)
TEAL, BRASS, INK, RUST = "#0f5c5a", "#c8932b", "#22302f", "#a8452c"
plt.rcParams.update({"figure.dpi": 110, "axes.spines.top": False, "axes.spines.right": False, "font.size": 10})

def fetch(name, url):
    """Attached Kaggle input first, then local cache, then the public source."""
    hit = glob.glob(f"/kaggle/input/**/{name}", recursive=True)
    if hit: return hit[0]
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=180) as r: blob = r.read()
        with open(p, "wb") as f: f.write(blob)
    return p
UCI = "https://kdd.ics.uci.edu/databases/kddcup98/epsilon_mirror/"
P = {n: fetch(n, u) for n, u in {
    "cup98lrn.zip": UCI + "cup98lrn.zip", "cup98val.zip": UCI + "cup98val.zip", "valtargt.txt": UCI + "valtargt.txt",
    "kl.zip": "https://assets.aeaweb.org/asset-server/articles-attachments/aer/data/dec07/20060421_data.zip",
    "petfinder-mini.zip": "http://storage.googleapis.com/download.tensorflow.org/data/petfinder-mini.zip"}.items()}
def member(zp, tail):
    z = zipfile.ZipFile(zp); n = [m for m in z.namelist() if m.lower().endswith(tail.lower()) and "__MACOSX" not in m][0]
    return io.BytesIO(z.read(n))
print("data ready")

# %% [markdown]
# ## 1. Ask, or just share the news?
#
# **Data.** KDD Cup 1998 (Parsa, 1998, UCI, CC BY 4.0): 95,412 learning and 96,367 validation records from a national veterans organisation. Every person was mailed, and we know what each gave back. That is the rare part. We can score any "who should we ask" rule on what really happened, including the money it would have missed.
#
# **Restraint in features.** The file has 481 columns. We use **four**: largest gift, number of gifts, months since the last gift, years since the first. A volunteer with a spreadsheet can produce those from three columns (`donor, date, amount`). The largest gift is divided by the ledger's own median, so the model has no currency.

# %%
def months(s):
    s = pd.to_numeric(s, errors="coerce"); s = s.where(s > 0); return (s // 100) * 12 + s % 100
USE = ["CONTROLN","NGIFTALL","MAXRAMNT","MINRAMNT","AVGGIFT","LASTGIFT","LASTDATE","FISTDATE","NUMPROM","NUMPRM12"]
lrn = pd.read_csv(member(P["cup98lrn.zip"], "cup98LRN.txt"), usecols=USE + ["TARGET_B","TARGET_D"], low_memory=False)
val = pd.read_csv(member(P["cup98val.zip"], "cup98VAL.txt"), usecols=USE, low_memory=False)
val = val.merge(pd.read_csv(P["valtargt.txt"]), on="CONTROLN", validate="1:1")
NOW = 97 * 12 + 6                                            # the mailing went out in June 1997
def four(d, med=None):
    big = d.MAXRAMNT.clip(0, 300); med = med or float(big.median())
    f = pd.DataFrame({"max_rel": big / med, "n": d.NGIFTALL, "since_last": NOW - months(d.LASTDATE),
                      "years": (NOW - months(d.FISTDATE)) / 12}).astype(float)
    return f.fillna({"years": 0}), med
def twelve(d):
    f, _ = four(d); age = (NOW - months(d.FISTDATE)).clip(lower=6) / 12
    return f.assign(last=d.LASTGIFT.clip(0,200), avg=d.AVGGIFT.clip(0,200), low=d.MINRAMNT.clip(0,100), asks=d.NUMPROM,
                    asks12=d.NUMPRM12, rate=d.NGIFTALL/d.NUMPROM.clip(lower=1), per_year=d.NGIFTALL/age,
                    trend=(d.LASTGIFT/d.AVGGIFT).clip(0,5)).astype(float)
A, MED = four(lrn); V, _ = four(val); y, yv = lrn.TARGET_D.values, val.TARGET_D.values
COST = 0.68                                                 # official cost of one letter, USD
net = lambda gifts, ask, c=COST: float(((gifts - c) * ask).sum())
print(f"learning {len(A):,}  validation {len(V):,}  response {100*(y>0).mean():.2f}%  median largest gift ${MED:.0f}")
print(f"ask everyone: learning ${net(y,1+0*y):,.0f}, validation ${net(yv,1+0*yv):,.0f}  (published reference: $10,560)")
assert abs(net(yv, 1+0*yv) - 10560) < 2

# %% [markdown]
# ### Choosing the model on the learning file only
# Gifts are mostly zero with a long right tail, so we fit expected dollars directly with a Tweedie loss instead of a yes/no classifier. Monotone constraints keep it sane on ledgers it has never seen: a larger past gift or more gifts can never lower the score, a longer silence can never raise it. We compare it with a 12-column version to see what the restraint costs.

# %%
def tweedie(mono=None, leaves=4, trees=90, seed=SEED):
    return lgb.LGBMRegressor(objective="tweedie", tweedie_variance_power=1.3, num_leaves=leaves, learning_rate=.05, n_estimators=trees,
        min_child_samples=400, subsample=.7, subsample_freq=1, colsample_bytree=.75, reg_lambda=20, monotone_constraints=mono,
        random_state=seed, deterministic=True, force_row_wise=True, verbose=-1, n_jobs=4)
MONO = [1, 1, -1, 0]; Z = twelve(lrn); cap = np.minimum(y, 100)
rows = []
for name, X, mono, leaves, trees in (("4 columns, monotone (ships)", A, MONO, 4, 90), ("4 columns, free", A, None, 4, 90), ("12 columns, free", Z, None, 4, 150)):
    res = []
    for s in (0, 1):
        oof = np.zeros(len(y))
        for tr, te in KFold(5, shuffle=True, random_state=s).split(X):
            oof[te] = tweedie(mono, leaves, trees, s).fit(X.iloc[tr], cap[tr]).predict(X.iloc[te])
        res.append((net(y, oof > COST), (oof > COST).mean()))
    rows.append((name, *[r[0] for r in res], np.mean([r[1] for r in res])))
cv = pd.DataFrame(rows, columns=["model", "CV profit, seed 0", "CV profit, seed 1", "share asked"]).round(2)
print(f"ask everyone on the learning file: ${net(y,1+0*y):,.0f}"); cv

# %% [markdown]
# ### One look at the official validation file
# The comparison people usually build is a response classifier: ask whoever is most likely to reply. On this file likelihood and gift size pull in opposite directions, so that rule leaves money behind.

# %%
ask_model = tweedie(MONO).fit(A, cap); pv = ask_model.predict(V)
lr = LogisticRegression(max_iter=1000).fit((np.log1p(A) - np.log1p(A).mean()) / np.log1p(A).std(), y > 0)
like = lr.predict_proba((np.log1p(V) - np.log1p(A).mean()) / np.log1p(A).std())[:, 1]
full = tweedie(None, 4, 150).fit(Z, cap).predict(twelve(val))
share = (pv > COST).mean(); k = int(len(yv) * share); top = np.zeros(len(yv), bool); top[np.argsort(-like)[:k]] = True
rules = {"Ask everyone": np.ones(len(yv), bool), "Most likely to reply (same number asked)": top,
         "Doorbell, 4 columns": pv > COST, "Upper bound check, 12 columns": full > COST}
B = 1000; W = rng.poisson(1, (B, len(yv))).astype(np.float32); base = W @ ((yv - COST)).astype(np.float32)
tab = []
for n, a in rules.items():
    d = W @ (((yv - COST) * a)).astype(np.float32) - base; lo, hi = np.percentile(d, [2.5, 97.5])
    tab.append((n, f"{100*a.mean():.0f}%", round(net(yv, a)), round(net(yv, a) - net(yv, rules['Ask everyone'])), f"[{lo:,.0f}, {hi:,.0f}]", round(yv[a].sum() / yv.sum(), 3)))
del W
R["kdd"] = {t[0]: dict(asked=t[1], profit=t[2], gain=t[3], ci=t[4], gifts_kept=t[5]) for t in tab}
pd.DataFrame(tab, columns=["rule", "asked", "net $", "vs ask everyone", "95% bootstrap CI", "share of gifts kept"])

# %%
order = np.argsort(-pv); q = np.linspace(.02, 1, 50); curve = lambda o: [((yv - COST)[o[:int(len(o)*s)]]).sum() for s in q]
fig, ax = plt.subplots(1, 2, figsize=(11, 3.8))
ax[0].plot(q*100, curve(order), color=TEAL, lw=2.5, label="Doorbell, 4 columns"); ax[0].plot(q*100, curve(np.argsort(-like)), color=RUST, lw=1.6, label="most likely to reply")
ax[0].plot(q*100, curve(rng.permutation(len(yv))), color="#999", lw=1, ls="--", label="at random"); ax[0].axvline(share*100, color=BRASS, lw=1)
ax[0].set(xlabel="% of people asked", ylabel="net $ on validation", title="Who gets asked"); ax[0].legend(frameon=False)
dec = pd.DataFrame({"pred": pv, "real": yv}).groupby(pd.qcut(pv, 10, labels=False)).mean()
ax[1].plot([0, 2], [0, 2], color="#bbb", lw=1); ax[1].scatter(dec.pred, dec.real, color=TEAL, s=40)
ax[1].set(xlabel="predicted $ per ask, by decile", ylabel="actual $ per ask", title="Calibration on unseen people", xlim=(0, 2), ylim=(0, 2)); plt.tight_layout(); plt.show()
R["kdd_deciles"] = dec.round(3).to_dict("list"); print(dec.round(2).T.to_string())

# %% [markdown]
# ## 2. Does it survive a different charity?
#
# Holdout rows from the same mailing are the easy test. The harder one is a different organisation, year and audience: the Karlan & List (2007) field experiment, 50,083 prior donors of a US political non-profit mailed in 2005. **We train nothing on it.** The four columns are rebuilt from its replication file and the frozen model ranks people.
#
# The order should transfer; the price level should not, since people give more to some causes than others. So the app does what a rescuer would do: **ring a random 10% first**, learn one scaling number from that pilot, then decide for the other 90%. We repeat the random pilot 300 times.

# %%
kl = pd.read_stata(member(P["kl.zip"], "AERtables1-5.dta"), convert_categoricals=False)
kl = kl.dropna(subset=["amount", "HPA", "freq", "MRM2", "years"]).astype(float); yk = kl.amount.values
hpa = kl.HPA.clip(0, 300); K = pd.DataFrame({"max_rel": hpa / hpa.median(), "n": kl.freq, "since_last": kl.MRM2, "years": kl.years})
pk = ask_model.predict(K)
def keep(score, s=(.2, .4, .6)): o = np.argsort(-np.asarray(score)); return [round(yk[o[:int(len(o)*v)]].sum() / yk.sum(), 3) for v in s]
kt = pd.DataFrame({"Doorbell (trained elsewhere)": keep(pk), "largest gift": keep(K.max_rel), "most gifts": keep(K.n), "most recent": keep(-K.since_last), "random": [.2, .4, .6]},
                  index=["ask 20%", "ask 40%", "ask 60%"]).T
g, a_, s_ = [], [], []
for _ in range(300):
    pilot = rng.random(len(yk)) < .10; rest = ~pilot; s = yk[pilot].sum() / pk[pilot].sum(); ask = pk[rest] * s > COST
    g.append((net(yk[rest], ask) - net(yk[rest], np.ones(rest.sum()))) / .9); a_.append(ask.mean()); s_.append(s)
R["kl"] = dict(kept=kt.to_dict("index"), everyone=round(net(yk, 1+0*yk)), gain_median=round(np.median(g)), gain_p5=round(np.percentile(g, 5)), gain_p95=round(np.percentile(g, 95)),
               worse_than_everyone=float(np.mean(np.array(g) < 0)), asked=round(float(np.mean(a_)), 3), scale=[round(float(v), 2) for v in np.percentile(s_, [5, 50, 95])])
print(f"ask everyone nets ${R['kl']['everyone']:,}; after a 10% pilot Doorbell adds ${R['kl']['gain_median']:,} (5th to 95th pct ${R['kl']['gain_p5']:,} to ${R['kl']['gain_p95']:,}), asking {100*R['kl']['asked']:.0f}%")
print("share of all gifts kept when only the top x% are asked"); kt

# %% [markdown]
# ### Small ledgers, and other prices
# A real rescuer may have 300 past donors, not 50,000. A 10% pilot is then 30 people, often with no gift at all. So the pilot is blended with a prior level, worth 300 asks, instead of being trusted outright. Below we cut the second charity into random small ledgers and replay the whole procedure. The prior level is deliberately wrong (half of the truth, then double) to see how much that hurts.
#
# We also vary the price of asking, written as a fraction of the average gift per ask. For cheap channels with generous donors the right answer is "ask everybody", and the app says so.

# %%
def replay(size, wrong, reps=400, prior_n=300, price=COST):
    gain, base_ = [], []
    for _ in range(reps):
        i = rng.choice(len(yk), size, replace=False); yy, rel = yk[i], pk[i] / pk[i].mean(); m = max(20, size // 10)
        level = (yy[:m].sum() + prior_n * yk.mean() * wrong) / (rel[:m].sum() + prior_n)
        ask = rel[m:] * level > price; gain.append(((yy[m:] - price) * ask).sum() - (yy[m:] - price).sum()); base_.append((yy[m:] - price).sum())
    return round(1000 * np.mean(gain) / (size - m)), round(1000 * np.mean(base_) / (size - m)), round(float(np.mean(np.array(gain) > 0)), 2)
small = pd.DataFrame([(n, w, *replay(n, w)) for n in (300, 1000, 5000) for w in (.5, 1, 2)], columns=["ledger size", "prior level / truth", "gain per 1,000 people, $", "ask everyone nets, $", "ledgers better off"])
R["small"] = small.values.tolist()
rk = pk / pk.mean() * yk.mean(); rv = pv / pv.mean() * yv.mean()
pr = pd.DataFrame([(f, round(float((rv > f*yv.mean()).mean()), 2), round(1000*(net(yv, rv > f*yv.mean(), f*yv.mean()) - net(yv, 1+0*yv, f*yv.mean()))/len(yv)), round(float((rk > f*yk.mean()).mean()), 2), round(1000*(net(yk, rk > f*yk.mean(), f*yk.mean()) - net(yk, 1+0*yk, f*yk.mean()))/len(yk))) for f in (.25, .5, .64, .86, 1.0)],
    columns=["price / average gift per ask", "KDD98 asked", "KDD98 gain per 1,000, $", "K-L asked", "K-L gain per 1,000, $"]); R["price"] = pr.values.tolist()
print(pr.to_string(index=False)); small

# %% [markdown]
# ### What the same experiment says about matching sponsors
# Letters were randomised, so this is causal. A match raises giving. A richer match does not clearly raise it further, which is why Doorbell only sells **1:1** sponsor matching: a sponsor's ringgit goes furthest there.

# %%
mt = []
c0 = kl[kl.treatment == 0].amount
for n, m in (("any match", kl.treatment == 1), ("1:1", kl.ratio == 1), ("2:1", kl.ratio == 2), ("3:1", kl.ratio == 3)):
    t = kl[m].amount; d = t.mean() - c0.mean(); se = (t.var()/len(t) + c0.var()/len(c0)) ** .5
    mt.append((n, round(t.mean(), 3), round(c0.mean(), 3), f"{100*d/c0.mean():+.1f}%", f"[{d-1.96*se:+.3f}, {d+1.96*se:+.3f}]"))
R["match"] = {m[0]: m[3:] for m in mt}; R["match_reply"] = [round(100*float((c0 > 0).mean()), 2), round(100*float((kl[kl.treatment == 1].amount > 0).mean()), 2)]
pd.DataFrame(mt, columns=["offer", "$ per letter", "control", "lift", "95% CI of difference, $"])

# %% [markdown]
# ## 3. When will the bell ring?
#
# **Data.** 11,537 real PetFinder.my listings (the public TensorFlow edition of the 2019 adoption-speed data) with one of five outcomes: same day, 1st week, 1st month, 2nd or 3rd month, still waiting after 100 days. We predict two probabilities, home within 30 days and still waiting after 100 days. Twelve plain facts about the listing go in. No photo, and no breed ranking: the model is not there to judge looks.
#
# Rescuers paste the same description into many listings, so listings whose first 60 characters match always stay in the same fold.

# %%
pet = pd.read_csv(member(P["petfinder-mini.zip"], "petfinder-mini.csv"))
def listing(d):
    yes = {"Yes": 1, "No": 0, "Not Sure": -1}
    return pd.DataFrame({"dog": (d.Type == "Dog")*1, "age": d.Age.clip(0, 120), "mixed": d.Breed1.isin(["Mixed Breed", "Domestic Short Hair", "Domestic Medium Hair", "Domestic Long Hair"])*1,
        "female": (d.Gender == "Female")*1, "size": d.MaturitySize.map({"Small": 1, "Medium": 2, "Large": 3, "Extra Large": 4}), "fur": d.FurLength.map({"Short": 1, "Medium": 2, "Long": 3}),
        "vacc": d.Vaccinated.map(yes), "ster": d.Sterilized.map(yes), "healthy": (d.Health == "Healthy")*1, "fee": d.Fee.clip(0, 500), "photos": d.PhotoAmt.clip(0, 15),
        "words": d.Description.fillna("").str.split().str.len().clip(0, 300)}).astype(float)
L = listing(pet); text = pd.factorize(pet.Description.fillna("").str[:60])[0]; T = {"home30": (pet.AdoptionSpeed <= 2).values, "wait100": (pet.AdoptionSpeed == 4).values}
clf = lambda: lgb.LGBMClassifier(num_leaves=8, n_estimators=200, learning_rate=.05, min_child_samples=60, subsample=.8, subsample_freq=1, colsample_bytree=.6, reg_lambda=5, random_state=SEED, deterministic=True, force_row_wise=True, verbose=-1, n_jobs=4)
OOF, tab = {}, []
simple = (L.dog * 10 + pd.cut(L.age, [-1, 2, 5, 12, 36, 999], labels=False)).values
for name, t in T.items():
    o, b = np.zeros(len(t)), np.zeros(len(t))
    for tr, te in GroupKFold(5).split(L, t, text):
        o[te] = clf().fit(L.iloc[tr], t[tr]).predict_proba(L.iloc[te])[:, 1]
        m = pd.Series(t[tr]).groupby(simple[tr]).mean(); b[te] = pd.Series(simple[te]).map(m).fillna(t[tr].mean())
    OOF[name] = o; tab.append((name, round(t.mean(), 3), round(roc_auc_score(t, o), 3), round(roc_auc_score(t, b), 3), round(brier_score_loss(t, o), 4), round(brier_score_loss(t, b), 4), round(t.mean()*(1-t.mean()), 4)))
R["home"] = {t[0]: dict(base=t[1], auc=t[2], auc_table=t[3], brier=t[4], brier_table=t[5], brier_const=t[6]) for t in tab}
pd.DataFrame(tab, columns=["target", "base rate", "AUC", "AUC species-age table", "Brier", "Brier table", "Brier constant"])

# %%
fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
for a, (n, t) in zip(ax, T.items()):
    d = pd.DataFrame({"p": OOF[n], "t": t}).groupby(pd.qcut(OOF[n], 10, labels=False)).mean(); a.plot([0, 1], [0, 1], color="#bbb", lw=1); a.scatter(d.p, d.t, color=TEAL)
    a.set(title={"home30": "Home within 30 days", "wait100": "Still waiting after 100 days"}[n], xlabel="forecast", ylabel="what happened", xlim=(0, 1), ylim=(0, 1)); R.setdefault("home_cal", {})[n] = d.round(3).to_dict("list")
plt.tight_layout(); plt.show()

# %% [markdown]
# ### The idea in one number: who rings, and who receives
# Sort listings by forecast. The fastest quarter rings far more often than the slowest quarter. In an ordinary sponsor page the slow quarter would have to raise its own money. Here the fast quarter's bells are passed to it.

# %%
qr = pd.qcut(OOF["home30"], 4, labels=False); r30 = pd.Series(T["home30"]).groupby(qr).mean(); r100 = pd.Series(T["wait100"]).groupby(qr).mean()
R["cross"] = dict(home30=r30.round(3).tolist(), wait100=r100.round(3).tolist(), ratio=round(r30[3] / r30[0], 2))
slow = OOF["wait100"]; nb = []                                 # who should be behind the next door? choose 1 of 8 neighbours
for _ in range(4000):
    g8 = rng.choice(len(slow), 8, replace=False); nb.append((T["wait100"][g8[np.argmax(slow[g8])]], T["wait100"][g8].mean()))
R["next_door"] = [round(float(v), 3) for v in np.mean(nb, axis=0)]
print(f"bells within 30 days: slowest quarter {100*r30[0]:.0f}%, fastest quarter {100*r30[3]:.0f}%")
print(f"next door picked by forecast: {100*R['next_door'][0]:.0f}% really did wait past 100 days, against {100*R['next_door'][1]:.0f}% picked at random")

# %% [markdown]
# ### A rescuer's month, and a bell that rings too often
# Add up the forecasts for a rescuer's animals and you have the number of bells to expect. The same sum catches cheating: if "homecomings" are claimed that the forecast finds wildly unlikely, the bell pauses and a person looks. The tail probability is exact (Poisson-binomial).
#
# Real rescuers are not random samples, so the false-alarm rate is also measured on batches that share pasted text, our best stand-in for one rescuer. Attacks are simulated: a cheat marks a share of the animals still waiting as home.

# %%
def tail(p, k):
    d = np.zeros(len(p) + 1); d[0] = 1
    for x in p: d[1:] = d[1:] * (1 - x) + d[:-1] * x; d[0] *= 1 - x
    return d[k:].sum()
p30, h30 = OOF["home30"], T["home30"].astype(int); N = 20
groups = [np.flatnonzero(text == g) for g, c in pd.Series(text).value_counts().items() if 5 <= c <= 200]
def batches(kind, n=1500):
    for _ in range(n):
        yield rng.choice(len(p30), N, replace=False) if kind == "mixed" else (lambda g: g if len(g) <= N else rng.choice(g, N, replace=False))(groups[rng.integers(len(groups))])
err, bas, fa = [], [], {}
for kind in ("mixed", "same text"):
    ps = []
    for i in batches(kind):
        ps.append(tail(p30[i], h30[i].sum()))
        if kind == "mixed": err.append(abs(p30[i].sum() - h30[i].sum())); bas.append(abs(N * h30.mean() - h30[i].sum()))
    fa[kind] = [round(float(np.mean(np.array(ps) < t)), 4) for t in (.01, .001)]
power = {}
for share_ in (.5, .75, 1.0):
    for slowish in (False, True):
        hit = []; pool = np.flatnonzero(p30 < np.quantile(p30, .5)) if slowish else np.arange(len(p30))
        for _ in range(600):
            i = rng.choice(pool, N, replace=False); fake = (h30[i] == 0) & (rng.random(N) < share_); hit.append(tail(p30[i], (h30[i] | fake).sum()) < .01)
        power[f"{int(share_*100)}% of waiting animals faked, " + ("slow half" if slowish else "any animals")] = round(float(np.mean(hit)), 3)
R["guard"] = dict(month_mae=round(float(np.mean(err)), 2), month_mae_base=round(float(np.mean(bas)), 2), false_alarm=fa, power=power, n_text_groups=len(groups))
print(f"bells next month for 20 animals: off by {np.mean(err):.2f} on average (base rate only: {np.mean(bas):.2f})")
print("false alarms at 1% / 0.1%:", fa); print(json.dumps(power, indent=1))

# %% [markdown]
# ## 4. The price of asking, and money per 1,000 active users
#
# An unwanted request is not free. M+R Benchmarks 2026 reports for non-profit email: 0.23% unsubscribe per message, $2.40 raised per subscriber per year, about 16% yearly list loss. A lost reader therefore costs about $2.40 / 0.16 = $15, and one request costs 0.0023 x 15 = **about 3.5 US cents (RM0.15) of future giving** before any postage. That is the default on the app's "price of asking" slider. The same report puts fundraising email at $54 per 1,000 messages, so price divided by average gift is about 0.64, inside the range tested in section 2. It is a derived benchmark, not a Malaysian measurement, and rescuers can move it.
#
# Below: three reply rates from three sources, no growth story. The RM20 gift is an assumption. The payment fee is a list price: RM1.25 flat per FPX bank transfer on the free plan of Billplz, a Malaysian gateway that can also split one payment between recipients (checked December 2026).

# %%
FX = 4.2                                                    # RM per USD, planning assumption
ping = round(.0023 * 2.40 / .16, 4); R["ping_usd"] = ping
follow_ring = float(h30.mean()) * .8                        # share of followers who hear a bell in a month; 0.8 because followers arrive during the month (assumption)
def economics(reply, gift=20, asked=.79, users=1000, cut=.10, fee_flat=1.25, mails_per_user=1.6):
    bells = users * follow_ring; gifts = bells * asked * reply; gross = gifts * gift; fees = gifts * fee_flat
    cost = users * mails_per_user * .16 / 1000 * FX          # email $0.16 per 1,000 (Amazon SES, Dec 2026); static hosting and in-browser models add nothing per user
    return dict(bells=round(bells), gifts=round(gifts, 2), gross_RM=round(gross, 2), payment_fees_RM=round(fees, 2), to_rescuers_RM=round((gross - fees) * (1 - cut), 2), petfinder_RM=round((gross - fees) * cut - cost, 2), running_cost_RM=round(cost, 2))
# 79% asked: the share the second charity would ask at the email price ratio of 0.64 (section 2)
SC = {"cold email, M+R 2026 (0.05%)": .0005, "warm donors, matched, Karlan-List (2.2%)": R["match_reply"][1] / 100, "lapsed donors by post, KDD98 (5.1%)": float((yv > 0).mean())}
R["econ"] = {k: economics(v) for k, v in SC.items()}; e1 = economics(1.0); be = e1["running_cost_RM"] / (e1["petfinder_RM"] + e1["running_cost_RM"]); R["break_even_reply"] = round(be, 5)
print(f"PetFinder.my's 10% covers the running cost once 1 ask in {1/be:,.0f} gets a gift"); pd.DataFrame(R["econ"]).T

# %% [markdown]
# ## 5. Export exactly what the site runs
# Trees are written as flat arrays and evaluated by about 30 lines of plain JavaScript. The site's test suite loads `parity.json` and must reproduce these predictions to 1e-6.

# %%
def flat(model, feats, link):
    out = []
    for t in model.booster_.dump_model()["tree_info"]:
        f, th, l, r, v = [], [], [], [], []
        def walk(nd):
            i = len(f); f.append(-1); th.append(0); l.append(0); r.append(0); v.append(0)
            if "leaf_value" in nd and "split_feature" not in nd: v[i] = nd["leaf_value"]; return i
            assert nd["decision_type"] == "<="; f[i] = nd["split_feature"]; th[i] = nd["threshold"]; l[i] = walk(nd["left_child"]); r[i] = walk(nd["right_child"]); return i
        walk(t["tree_structure"]); out.append([f, th, l, r, v])
    return dict(features=feats, link=link, trees=out)
final = {n: clf().fit(L, t) for n, t in T.items()}
bundle = dict(ask=dict(flat(ask_model, list(A.columns), "exp"), median_kdd_usd=MED), home30=flat(final["home30"], list(L.columns), "sigmoid"), wait100=flat(final["wait100"], list(L.columns), "sigmoid"))
ia, il = rng.choice(len(V), 200, replace=False), rng.choice(len(L), 200, replace=False)
parity = dict(ask=dict(x=V.iloc[ia].values.tolist(), y=ask_model.predict(V.iloc[ia]).tolist()), **{n: dict(x=L.iloc[il].values.tolist(), y=m.predict_proba(L.iloc[il])[:, 1].tolist()) for n, m in final.items()})
months3 = []                                                # three real 20-listing months for the "Try to cheat" page
for seed in (3, 5, 8):
    i = np.random.default_rng(seed).choice(len(p30), N, replace=False); months3.append([dict(type="dog" if L.dog[j] else "cat", age=int(L.age[j]), p=round(float(p30[j]), 3), home=int(h30[j])) for j in i])
for n, o in (("guard_months.json", months3), ("models.json", bundle), ("parity.json", parity), ("results.json", R)):
    with open(os.path.join(OUT, n), "w") as f: json.dump(o, f, separators=(",", ":"), default=float)
    print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, "KB")

# %% [markdown]
# ## 6. If the competition starter data is attached
# The public edition above has no rescuer ID. When the PetFinder.my starter data is attached to this notebook, the cell below repeats the 30-day forecast with **whole rescuers held out**, the stricter test. Without it, the cell says so and moves on.

# %%
cand = [p for p in glob.glob("/kaggle/input/**/train.csv", recursive=True) if "RescuerID" in open(p, encoding="utf8", errors="ignore").readline()]
if cand:
    s = pd.read_csv(cand[0]); X = s[[c for c in ["Type","Age","Gender","MaturitySize","FurLength","Vaccinated","Sterilized","Health","Fee","PhotoAmt","Quantity"] if c in s]].astype(float); t = (s.AdoptionSpeed <= 2).values; o = np.zeros(len(s))
    for tr, te in GroupKFold(5).split(X, t, s.RescuerID): o[te] = clf().fit(X.iloc[tr], t[tr]).predict_proba(X.iloc[te])[:, 1]
    print(f"rescuers held out: AUC {roc_auc_score(t, o):.3f}, Brier {brier_score_loss(t, o):.4f} on {len(s):,} listings")
else: print("Starter data not attached: rescuer-level holdout skipped. No number in the writeup depends on it.")

# %% [markdown]
# ## What this does not show
# * **Donor data is American and old.** KDD98 is from 1997, Karlan-List from 2005. The ranking crossed between two charities. Nobody has yet tested it on Malaysian donors, which is why the app starts every ledger with a 10% pilot.
# * **"Good news first" is our hypothesis.** The data shows whom to ask and how matching works. It does not show that a homecoming is a better moment than any other. The first thing a live pilot should do is randomise that.
# * **We looked at the KDD98 validation file more than once.** The shipped model was picked on the learning file, but earlier drafts had been scored on validation too. The second charity is the cleaner test.
# * **The forecast is modest.** It sorts animals usefully and its probabilities are honest, but it should never be shown to adopters as a verdict on an animal.
# * **The guard catches greedy cheats, not careful ones.** One invented homecoming looks like luck. Real rescuers also differ from the average, and about 1 honest same-text batch in 25 trips the 1% line. So an alarm pauses the bell for a person to look. It never accuses anybody by itself. Adopter confirmation and the holding period are there for that.
#
# **Sources.** Parsa, I. (1998). *KDD Cup 1998 Data*. UCI ML Repository, doi:10.24432/C5401H, CC BY 4.0. Karlan, D. & List, J. (2007). *Does Price Matter in Charitable Giving?* AER 97(5), 1774-1793, replication files. PetFinder.my mini dataset, TensorFlow tutorials edition. M+R Benchmarks 2026, email messaging.
