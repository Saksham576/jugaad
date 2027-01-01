# Jugaad

**A trip planner that repairs your plan when something goes wrong.**
Built for problem 5, TravelPilot, of the Agentic AI Hackathon '27 by Product Space.

Live: https://jugaad-tau-ten.vercel.app (with the AI model), or https://saksham576.github.io/jugaad/ (built-in helper only)

## The problem

Travel apps are good at making a plan and bad at keeping it alive. When a fort is shut or a train is three hours late, you are left standing on the road, redoing the whole day on your phone. Most planners, asked again, hand you a completely different trip.

## What Jugaad does

- Plans a trip day by day from your dates, budget, interests and pace.
- **Repairs instead of restarting.** It touches only the days that broke, and asks the stops that survive to keep their old times.
- **Has a Plan B ready for every stop.** Each one is found by really running the repair with that stop shut.
- Shows every change as a proposal. Nothing moves until you say yes.
- Locks in tickets you already hold, and warns you when two bookings clash.
- Knows what time it is in your trip, so finished stops are never rewritten.
- Watches the rain forecast and moves outdoor stops out of the wet hours.
- Answers questions in plain words: "Can I fit Birla Mandir into today?"

Jaipur and Mumbai are hand-built. Any other city is looked up live on OpenStreetMap.

## How it works

```
 you ──> agent.js ──> AI model (picks tools, writes the answer)
             │              │
             │        tools.js   7 tools, the only way to read or change the trip
             │              │
             └───────> engine.js  plans, repairs, prices and checks. No AI, no network.
                            │
                     proposal on screen ──> you accept or refuse
```

The AI decides *what you need*. The engine decides *what is possible*. Times, prices and places come from tools, and every number in an AI answer is checked against what the tools returned. If one doesn't match, the answer is thrown out. If the model is down, a small built-in helper uses the same tools, and the app says so.

**How a repair works:** remove what can't happen, keep the old times where they still fit, try every order of a broken day, drop the stop that hurts least, try to move it to another day, then fill the gap. `audit()` is a second checker, written separately, that looks for closed doors, rain, missed bookings and impossible travel.

## Run it

```
npm start        # opens a local server, no install needed
npm test         # includes 400 random trips with random trouble
```

**AI model:** the app calls free models that can use tools through OpenRouter: Nemotron 3 Ultra first, then GLM 5.3, then Gemma 4. Either deploy the folder to Vercel and set `OPENROUTER_API_KEY` (`api/chat.js` keeps it off the page), or paste your own key under "AI settings".

## Who did what

Built inside the event window, 1 to 3 January 2027.

- **Saksham Tiwari:** entered the event, directs the project and approves what gets published.
- **AI (Claude):** suggested the problem and the idea, wrote the code, the tests and this page, and looked up the opening hours.
- **AI inside the product:** the OpenRouter models above, which read questions and pick tools. They do not make the plan.

## Limits

- Cab times and hotel prices are estimates, not live bookings.
- It doesn't buy or cancel tickets.
- Where the numbers come from: [DATA-SOURCES.md](DATA-SOURCES.md)

Code: MIT. Fonts: Khand and Hind, SIL Open Font License.
