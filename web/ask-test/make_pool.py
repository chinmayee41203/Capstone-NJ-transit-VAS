"""Builds pool.json: ~500 questions worded the way people ask, each labelled with what the
Ask page should understand (intent, routes, hub, days, hours). Run check in the browser:
see README in this folder. Re-run this script to regenerate (fixed random seed)."""
import json, random
from pathlib import Path

rnd = random.Random(7)
ROUTES = ['119', '87', '126', '1', '62', '158', '39', '85', '2', '88', '107', '166', '10', '13', '25', '70', '80', '190']
MINE = ['87', '119', '126', '85', '88', '2']
HUBS = {
    'pabt': ['Port Authority', 'PABT', 'port authority bus terminal', 'the Port Authority', '42nd street', 'midtown', 'NYC'],
    'jsq': ['Journal Square', 'JSQ', 'journal sq'],
    'hob': ['Hoboken', 'Hoboken terminal'],
    'npk': ['Newark Penn', 'Newark Penn Station', 'Newark'],
    'sec': ['Secaucus', 'Secaucus Junction'],
}
TIMES = [('in the morning', [6, 8]), ('during the evening rush', [16, 18]), ('at 5pm', [17, 17]), ('around 8 am', [8, 8]),
         ('at 6:30 pm', [18, 18]), ('between 4 and 7 pm', [16, 18]), ('at night', [20, 23]), ('in the afternoon', [12, 15]),
         ('at lunch time', [11, 13]), ('after work', [16, 18]), ('in the am rush', [6, 8]), ('at 7 in the morning', [7, 7]),
         ('during morning rush hour', [6, 8]), ('at 17:00', [17, 17]), ('late at night', [0, 4]), ('at 9 pm', [21, 21])]
DAYS = [('on weekdays', 0), ('on weekends', 1), ('on saturday', 1), ('on sundays', 1), ('on a monday', 0), ('on workdays', 0),
        ('during the week', 0), ('on fridays', 0), ('at the weekend', 1), ('mon-fri', 0)]

pool = []
def add(q, intent, routes=None, hub=None, days=None, hours=None, alt=None):
    pool.append({'q': q, 'intent': intent, 'alt': alt or [], 'routes': routes or [], 'hub': hub, 'days': days, 'hours': hours})

def pick(xs): return rnd.choice(xs)
def hubname(k): return pick(HUBS[k])

# ---- route reliability
T = ['how late is the {r}', 'is the {r} usually on time', 'how reliable is route {r}', '{r} bus delays', 'is bus {r} late a lot',
     'how bad is the {r}', 'how punctual is the {r}', 'on time rate for the {r}', 'average delay on the {r}', "what's the {r} like",
     'is the {r} reliable', 'how often is the {r} late', 'does the {r} run on time', 'how delayed does the {r} get', '{r} lateness',
     'tell me about route {r}', 'how is the {r} bus', 'whats the typical delay for the {r}', 'is the {r} any good', 'how late does the {r} usually run']
for _ in range(60):
    r = pick(ROUTES); q = pick(T).format(r=r); d = h = None
    if rnd.random() < .5: tp, h = pick(TIMES); q += ' ' + tp
    if rnd.random() < .4: dp, d = pick(DAYS); q += ' ' + dp
    add(q, 'summary', [r], days=d, hours=h, alt=['when'])

# ---- overview (no route / hub)
T = ["what's the scenario {x}", 'how are buses {x}', 'overall how late are buses {x}', "how's nj transit doing {x}", 'give me an overview {x}',
     'general picture of bus delays {x}', 'are buses late {x}', 'how reliable are nj transit buses {x}', 'is the bus system on time {x}',
     'how bad are delays {x}', 'what is the on time rate {x}', 'summary of bus performance {x}', 'how late do buses run {x}', 'bus situation {x}',
     'are nj transit buses reliable {x}', 'how punctual are buses {x}']
for _ in range(40):
    x, d, h = '', None, None
    c = rnd.random()
    if c < .45: x, d = pick(DAYS)
    elif c < .85: x, h = pick(TIMES)
    add(pick(T).format(x=x).strip(), 'summary', days=d, hours=h)

# ---- hub reliability
T = ['how late are buses at {h}', '{h} delays', 'is {h} bad', 'how reliable are buses at {h}', 'delays around {h}', 'how is {h}',
     'buses at {h}', 'how late do buses get at {h}', 'what are delays like at {h}']
for _ in range(30):
    k = pick(list(HUBS)); q = pick(T).format(h=hubname(k)); d = h = None
    if rnd.random() < .5: tp, h = pick(TIMES); q += ' ' + tp
    if rnd.random() < .3: dp, d = pick(DAYS); q += ' ' + dp
    add(q, 'summary', hub=k, days=d, hours=h, alt=['when'])

# ---- planning / buffer at hubs
T = [('how early should i get to {h} {t}', 'leave'), ('how much buffer should i leave for {h} {t}', None), ('when should i be at the stop at {h} {t}', 'leave'),
     ('i need to get to {h} by {t}, how much time should i allow', 'arrive'), ('how much extra time for arriving at {h} {t}', 'arrive'),
     ('how early do i need to be at {h} to catch a bus {t}', 'leave'), ('buffer for leaving {h} {t}', 'leave'), ('planning a trip to {h} {t}', 'arrive'),
     ('how much time should i give myself to reach {h} {t}', 'arrive'), ('to be safe how early should i leave for {h} {t}', None)]
for _ in range(40):
    k = pick(list(HUBS)); tpl, _dir = pick(T); tp, h = pick([t for t in TIMES if t[1][0] == t[1][1]] + [TIMES[0], TIMES[1]])
    add(tpl.format(h=hubname(k), t=tp), 'buffer', hub=k, hours=h)
T = ['when should i be at the stop for the {r} {t}', 'how early should i catch the {r} {t}', 'how much buffer for the {r} {t}',
     'how much time to allow on the {r} {t}', 'i take the {r} {t}, how early should i leave home']
for _ in range(15):
    r = pick(ROUTES); tp, h = pick(TIMES); add(pick(T).format(r=r, t=tp), 'buffer', [r], hours=h)

# ---- when
T = ['when is the {r} worst', 'what time is the {r} most late', 'best time to take the {r}', 'what hour is the {r} least reliable',
     'when does the {r} run late', 'when should i avoid the {r}', 'what time of day is the {r} best', 'when is the {r} most on time',
     'worst time to ride the {r}', 'at what time is the {r} most delayed']
for _ in range(30):
    r = pick(ROUTES); q = pick(T).format(r=r); d = None
    if rnd.random() < .3: dp, d = pick(DAYS); q += ' ' + dp
    add(q, 'when', [r], days=d)
T = ['which hour is worst at {h}', 'when are buses worst at {h}', 'best time to leave {h}', 'what time is busiest for delays at {h}']
for _ in range(10):
    k = pick(list(HUBS)); add(pick(T).format(h=hubname(k)), 'when', hub=k, alt=['buffer'])
T = ['when are buses least reliable {x}', 'what time of day are buses worst {x}', 'what is the worst time to take a bus {x}', 'best time of day to ride {x}']
for _ in range(10):
    x, d = pick(DAYS + [('', None)]); add(pick(T).format(x=x).strip(), 'when', days=d)

# ---- where along a route
T = ['where does the {r} lose time', 'which stretch of the {r} is slowest', 'where does the {r} get delayed', 'which part of the {r} route is worst',
     'where on the {r} do delays build up', 'where does the {r} fall behind', 'which section of the {r} slows down', 'where is the {r} slowest']
for _ in range(25):
    r = pick(ROUTES); q = pick(T).format(r=r); h = None
    if rnd.random() < .3: tp, h = pick(TIMES); q += ' ' + tp
    add(q, 'where', [r], hours=h)
T = ['which stops are worst on the {r}', 'worst stops on route {r}', 'which stop on the {r} is most late', 'most delayed stops for the {r}']
for _ in range(10):
    r = pick(ROUTES); add(pick(T).format(r=r), 'where', [r], alt=['worst'])

# ---- ranking
T = ['worst routes {x}', 'most unreliable bus routes {x}', 'which bus is the most reliable {x}', 'top 5 worst routes {x}', 'best bus routes {x}',
     'which routes are always late {x}', 'least reliable buses {x}', 'which route has the most delays {x}', 'most punctual routes {x}', 'which buses should i avoid {x}']
for _ in range(30):
    c = rnd.random(); x, d, h = '', None, None
    if c < .4: x, d = pick(DAYS)
    elif c < .8: x, h = pick(TIMES)
    q = pick(T).format(x=x).strip()
    add(q, 'best' if any(w in q for w in ['best', 'most reliable', 'most punctual']) else 'worst', days=d, hours=h)
T = ['worst routes at {h}', 'best routes from {h}', 'which buses at {h} are most late', 'least reliable routes leaving {h}']
for _ in range(15):
    k = pick(list(HUBS)); q = pick(T).format(h=hubname(k))
    add(q, 'best' if 'best' in q else 'worst', hub=k)
T = ['is the {r} the worst route', 'how does the {r} rank', 'is the {r} one of the worst buses', 'is the {r} the best route']
for _ in range(10):
    r = pick(ROUTES); q = pick(T).format(r=r); add(q, 'best' if 'best' in q else 'worst', [r])

# ---- compare
T = ['compare {a} and {b}', '{a} vs {b}', 'which is better {a} or {b}', 'is the {a} more reliable than the {b}', '{a} or {b} which is more on time',
     'should i take the {a} or the {b}', 'difference between route {a} and route {b}', 'is {a} better than {b}']
for _ in range(30):
    a, b = rnd.sample(ROUTES, 2); q = pick(T).format(a=a, b=b); d = None
    if rnd.random() < .3: dp, d = pick(DAYS); q += ' ' + dp
    add(q, 'compare', [a, b], days=d)

# ---- weekdays vs weekends
T = ['are weekends worse than weekdays', 'weekday vs weekend for the {r}', 'is {h} different on weekends', 'does the {r} run better on saturdays than weekdays',
     'are buses better on weekends', 'how do weekends compare to weekdays at {h}', 'is the {r} worse on weekends', 'weekend vs weekday delays',
     'are weekdays or weekends more reliable', 'do buses run later on the weekend than during the week']
for _ in range(25):
    tpl = pick(T); r = pick(ROUTES); k = pick(list(HUBS))
    q = tpl.format(r=r, h=hubname(k))
    add(q, 'weekend', [r] if '{r}' in tpl else [], hub=k if '{h}' in tpl else None)

# ---- carried / terminal
T = ['are buses late leaving {h} or on the road', 'do buses leave {h} late', 'is the delay from the terminal at {h}', 'where does lateness come from at {h}',
     'are buses already late at the gate at {h}', 'do buses fall behind on the road after {h}', 'is it the terminal or traffic at {h}']
for _ in range(20):
    k = pick(list(HUBS)); add(pick(T).format(h=hubname(k)), 'carried', hub=k, alt=['why', 'summary'])
for q in ['are buses late from the terminal or do they get late on the road', 'is lateness carried out of the terminals', 'do buses build up delay on the road']:
    add(q, 'carried')

# ---- my routes: crowding, breakdowns, handling, fares
T = ['when is the {r} most crowded', 'is the {r} full in the morning', 'can i get a seat on the {r} at 8am', 'how packed is the {r}', 'is the {r} crowded after work',
     'when is the {r} busiest']
for _ in range(20):
    r = pick(MINE); q = pick(T).format(r=r); add(q, 'crowd', [r], alt=['summary', 'when'])
for q in ['which of my buses is most packed', 'which bus is most crowded', 'when are buses full']: add(q, 'crowd')
T = ['what if the {r} breaks down', "how long till the next bus if the {r} doesn't show", 'if the {r} never comes how long do i wait', 'what happens when the {r} disappears',
     'how long is the wait after a {r} breakdown']
for _ in range(15):
    r = pick(MINE); add(pick(T).format(r=r), 'breakdown', [r])
for q in ['if my bus never comes how long do i wait', 'what happens if a bus breaks down', 'how long until the next bus if mine is a no show']: add(q, 'breakdown')
T = ['does a late {r} catch up', 'if the {r} starts late does it stay late', 'can the {r} make up time', 'does the {r} recover from delays']
for _ in range(12):
    r = pick(MINE); add(pick(T).format(r=r), 'handling', [r])
T = ['fare for the {r}', 'how much does the {r} cost', 'ticket price for the {r}', 'monthly pass for the {r}', 'how much is a ride on the {r}', 'what zones does the {r} cover']
for _ in range(18):
    r = pick(MINE); add(pick(T).format(r=r), 'fare', [r])

# ---- cancellations
T = ['which routes get cancelled most', 'how often is the {r} cancelled', 'cancellations {x}', 'why are buses cancelled', 'are trips on the {r} ever cancelled',
     'most cancelled buses {x}', 'how many cancellations on the {r}']
for _ in range(25):
    tpl = pick(T); r = pick(ROUTES); x, d = pick(DAYS + [('', None)])
    add(tpl.format(r=r, x=x).strip(), 'cancel', [r] if '{r}' in tpl else [], days=d if '{x}' in tpl else None)

# ---- why
for _ in range(10):
    r = pick(ROUTES); add(pick(['why is the {r} always late', 'why does the {r} run late', 'what causes delays on the {r}']).format(r=r), 'why', [r], alt=['where'])
for q in ['why are buses late', 'what causes bus delays', 'why is nj transit always late']: add(q, 'why', alt=['summary'])

# ---- data can't answer (bus-related)
for q in ['does rain make buses late', 'are buses worse in the snow', 'does bad weather slow buses down', 'how many people ride the 126', 'what is the ridership on route 1',
          'how many passengers use port authority', 'is the 119 late right now', 'where is my bus now', 'is the 126 running today', 'live bus times for the 87',
          'is the PATH train on time', 'how reliable is nj transit rail', 'are trains late at secaucus', 'is the light rail reliable', 'is it safe to ride the bus at night',
          'driver names on the 119', 'how many people on the 87 this morning', 'will the 119 be late tomorrow because of snow']:
    add(q, 'cant')

# ---- help / greetings
for q in ['help', 'hi', 'hello', 'hey', 'what can you do', 'what can i ask', 'examples', 'what do you know']: add(q, 'help')

# ---- off topic
for q in ['what is the capital of france', 'who won the world cup', 'tell me a joke', 'what is 2 plus 2', 'recommend a good movie', 'how do i cook pasta',
          'what is the meaning of life', 'write me a poem', 'whats the stock price of apple', 'who is the president', 'translate hello to spanish',
          'how tall is mount everest', 'what is machine learning', 'best pizza in new jersey', 'how do i learn python', 'what year is it',
          'can you help with my homework', 'what is love', 'play some music', 'who are you', 'how to lose weight', 'what is bitcoin',
          'tell me about the moon', 'how does a car engine work', 'write an email to my boss']:
    add(q, 'unknown', alt=['help'])

# ---- casual noise: lowercase, no punctuation, typos, fillers
TYPO = [('weekdays', 'weekdys'), ('weekends', 'wkends'), ('morning', 'mornin'), ('evening', 'evng'), ('reliable', 'relaible'), ('buses', 'busses'),
        ('late', 'lat3'), ('crowded', 'crowdd')]
noisy = []
for item in rnd.sample(pool, 60):
    q = item['q']
    fx = rnd.random()
    if fx < .35: q = pick(['hey ', 'pls ', 'quick q: ', 'so ', 'um ']) + q
    elif fx < .6: q = q.upper() if rnd.random() < .3 else q.capitalize() + '??'
    else:
        for a, b in TYPO:
            if a in q and not (a == 'late' and b == 'lat3'): q = q.replace(a, b); break
        else: q = q + ' pls'
    noisy.append({**item, 'q': q})
pool += noisy

Path(__file__).with_name('pool.json').write_text(json.dumps(pool, indent=1, ensure_ascii=False), encoding='utf-8')
from collections import Counter
print(len(pool), Counter(p['intent'] for p in pool))
