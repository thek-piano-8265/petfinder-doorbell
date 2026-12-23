"""Simulated street, donors and guard months. Everything written here is invented for the demo except
the guard months, which are forecasts and outcomes of real listings from the public PetFinder.my mini dataset."""
import json, pathlib, numpy as np, datetime as dt
site = pathlib.Path(__file__).resolve().parents[1] / "site"; rng = np.random.default_rng(11); T0 = dt.date(2026, 12, 20)
res = {"ina": dict(name="Kak Ina", place="Ipoh", about="Feeds a lorong behind the wet market. 7 animals at home."), "wei": dict(name="Uncle Wei", place="George Town", about="Retired bus driver. Takes the cats nobody claims.")}
def a(id, name, type, age, sex, size, waited, r, line, wall, door, trim, needs, **k):
    d = dict(id=id, name=name, type=type, age=age, sex=sex, size=size, waited=waited, rescuer=r, line=line, wall=wall, door=door, trim=trim,
             needs=[dict(what=w, cost=c, paid=p) for w, c, p in needs], breed="mixed", fur=1, vacc=True, ster=age > 6, healthy=True, fee=0, photos=5, words=70, home=False, chain=[]); d.update(k); return d
A = [
 a("milo","Milo","dog",2,"male",2,6,"ina","Found in a longkang with sand in his ears.","#2c5aa0","#7a1f2b","#f4efe2",[("First vaccine",70,70),("Deworming",25,25)],listeners=46,coins=85),
 a("atok","Atok","dog",132,"male",2,412,"ina","Eleven years old. Sits up when a motorbike slows down.","#d9a441","#1f4e46","#fff6df",[("Dental cleaning",180,40),("Kibble, one month",95,0),("Skin medicine",60,0)],listeners=7,coins=0,fur=3,photos=2,words=28,healthy=False,chain=["Tepung","Pandan"]),
 a("kuih","Kuih","dog",3,"female",3,11,"ina","Sleeps on whichever shoe is newest.","#e9b7ae","#23424f","#fffaf0",[("First vaccine",70,30),("Deworming",25,0)],listeners=31,coins=40),
 a("satay","Satay","dog",74,"male",2,203,"ina","Smiles with his eyes shut. Always for the same uncle.","#8fb8a5","#5b2a1c","#f8f4e6",[("Heartworm test",90,0),("Kibble, one month",95,20)],listeners=9,coins=10,fur=2,photos=3,words=40,chain=["Pandan"]),
 a("kicap","Kicap","dog",58,"female",2,167,"ina","Watches lizards. Has never caught one.","#c96a4b","#f1e3c2","#fff",[("Spay surgery",250,60)],listeners=12,coins=0,photos=3,words=35,ster=False),
 a("santan","Santan","dog",26,"female",3,48,"ina","One ear up, one ear still deciding.","#3f7f86","#f0c14b","#fdf8ea",[("Booster vaccine",70,0),("Kibble, one month",95,0)],listeners=22,coins=15),
 a("boba","Boba","cat",2,"female",1,4,"wei","Rescued from a van engine in Jelutong.","#f0d9a8","#a33b2c","#fffaf0",[("First vaccine",60,60)],listeners=52,coins=70),
 a("kapas","Kapas","cat",3,"male",1,9,"wei","White until about eleven in the morning.","#54688f","#efe6d2","#fff",[("First vaccine",60,20)],listeners=38,coins=35),
 a("oyen","Oyen","cat",50,"male",2,95,"wei","Every street has an Oyen. This one is polite.","#7aa36f","#2b2f55","#fffbe9",[("Neuter surgery",150,0)],listeners=26,coins=20,ster=False),
 a("tompok","Tompok","cat",84,"female",2,338,"wei","Seven years old. Will work from home with you.","#b85a6a","#244b3c","#fff3ea",[("Blood test",140,0),("Kidney diet, one month",120,0)],listeners=8,coins=0,photos=2,words=30,chain=["Susu"]),
 a("kopi","Kopi","cat",61,"male",2,241,"wei","Crosses the road like he owns the council.","#e6e0d0","#1d3b63","#fff",[("Neuter surgery",150,30),("Kibble, one month",60,0)],listeners=10,coins=5,photos=3,words=33,ster=False,chain=["Susu"]),
 a("belang","Belang","cat",37,"female",1,132,"wei","Comes when called. Not when told.","#d77f3f","#173f3f","#fff5e0",[("Spay surgery",160,0)],listeners=14,coins=0,photos=4,words=45,ster=False)]
# simulated donor file: 640 past donors of one rescuer
rows, first = [], ["Aisyah","Wei Ling","Kumar","Farid","Mei","Hafiz","Priya","Jia Hui","Siti","Daniel","Nurul","Arjun","Li Wen","Zul","Grace","Suresh","Amira","Boon","Hana","Ravi"]
people = []
for i in range(640):
    years = rng.gamma(1.6, 1.5) + .1; n = 1 + rng.poisson(.9 * years * rng.gamma(1.2, .8)); lapse = min(years * 365, rng.gamma(1.3, 240)); base = float(np.exp(rng.normal(3.2, .75)))
    days = sorted({int(lapse)} | {int(x) for x in rng.uniform(lapse, years * 365 + 1, n - 1)}); name = f"{first[i % 20]} {i+1:03d}"
    for d in days: rows.append((name, T0 - dt.timedelta(days=int(d)), max(5, round(base * np.exp(rng.normal(0, .35)) / 5) * 5)))
    people.append(name)
rows.sort(key=lambda r: r[1])
(site/"data/sample_donors.csv").write_text("donor,date,amount\n" + "\n".join(f"{n},{d.isoformat()},{m}" for n, d, m in rows) + "\n", encoding="utf8", newline="\n")
json.dump(dict(note="Invented for the demo. Photos are real animals used as stand-ins, see photos/credits.json", rescuers=res, animals=A, sponsor=dict(name="a pet shop (simulated)", budget=500, left=500)),
          open(site/"data/street.json", "w", encoding="utf8"), ensure_ascii=False, indent=1)
print(len(rows), "gifts", len(people), "donors")
