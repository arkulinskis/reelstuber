import datetime
import json

from anvil import *
from anvil.js import window

from ._anvil_designer import PlanTemplate
from ... import lifetime, rs, state

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
FREE_PLANNED = 3   # same number as server_code/Studio.py: reels waiting in the plan without lifetime access
FEATURE = "A posting plan for every reel"


def when(at):
    """'2026-12-29T18:00' (the person's own clock) -> datetime."""
    d, t = at.split("T")
    y, m, day = [int(x) for x in d.split("-")]
    h, mi = [int(x) for x in t.split(":")[:2]]
    return datetime.datetime(y, m, day, h, mi)


def stamp(d):
    return "%04d-%02d-%02dT%02d:%02d" % (d.year, d.month, d.day, d.hour, d.minute)


class Plan(PlanTemplate):
    """#plan, the posting plan (guests too, from this browser): every ready or exported reel gets a day and a time, by
    hand or spread over chosen weekdays; the week is shown on the film strip (RS.planFilm); the plan goes to the
    person's own calendar as a file (RS.downloadIcs). The time lives in the clip's post dict: post["at"], post["done"]."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.reels = []
        self.film = None
        now = datetime.datetime.now()
        self.monday = (now - datetime.timedelta(days=now.weekday())).date()
        self.dom_nodes["start"].value = stamp(now + datetime.timedelta(days=1))[:10]
        self.days = list(state.store_get("rs-plan-days") or [1, 3, 5])
        self.dom_nodes["time"].value = state.store_get("rs-plan-time") or "18:00"
        self._draw_days()
        self.days_panel.add_event_handler("x-chip", self._day_chip)
        for p in (self.planned_panel, self.waiting_panel, self.done_panel):
            p.add_event_handler("x-save", self._row_save)
        self.load()

    def load(self):
        try:
            self.reels = rs.db("plan")
        except Exception as e:
            state.toast(rs.message(e), "error")
            self.reels = []
        upcoming = sorted([r["post"]["at"] for r in self._planned()])
        if upcoming and when(upcoming[0]).date() > self.monday + datetime.timedelta(days=6):
            first = when(upcoming[0]).date()
            self.monday = first - datetime.timedelta(days=first.weekday())
        self.draw()

    def leave(self):
        if self.film:
            self.film.dispose()

    # ---- what's where
    def _planned(self):
        return [r for r in self.reels if (r.get("post") or {}).get("at") and not r["post"].get("done")]

    def _waiting(self):
        return [r for r in self.reels if not (r.get("post") or {}).get("at") and not (r.get("post") or {}).get("done")]

    def draw(self):
        planned = sorted(self._planned(), key=lambda r: r["post"]["at"])
        waiting = sorted(self._waiting(), key=lambda r: -(r.get("score") or 0))
        done = [r for r in self.reels if (r.get("post") or {}).get("done")]
        self.full_part.visible = bool(self.reels)
        self.empty_part.visible = not self.reels
        self.ics_button.visible = bool(planned)
        self.spread_part.visible = bool(waiting)
        for panel, part, count, rows in ((self.planned_panel, self.planned_part, self.planned_count, planned),
                                         (self.waiting_panel, self.waiting_part, self.waiting_count, waiting),
                                         (self.done_panel, self.done_part, self.done_count, done)):
            panel.items = rows
            part.visible = bool(rows)
            count.text = state.plural(len(rows), "reel")
        self.spread_button.text = "Spread %s out" % state.plural(len(waiting), "reel")
        if self.reels:
            self._draw_week()

    def _draw_week(self):
        end = self.monday + datetime.timedelta(days=6)
        self.week_label.text = "%d %s to %d %s" % (self.monday.day, state.MONTHS[self.monday.month - 1], end.day, state.MONTHS[end.month - 1])
        today = datetime.datetime.now().date()
        days = []
        for i in range(7):
            d = self.monday + datetime.timedelta(days=i)
            days.append({"label": DAYS[i], "sub": str(d.day), "on": d == today})
        week = []
        for r in sorted(self._planned(), key=lambda x: x["post"]["at"]):
            n = (when(r["post"]["at"]).date() - self.monday).days
            if 0 <= n < 7:
                week.append({"id": r["id"], "day": n, "start": r.get("start") or 0, "end": (r.get("start") or 0) + r["seconds"],
                             "style": r["style"], "words": r["words"], "thumb": r["thumb"]})
        self.week_count.text = "%s this week" % state.plural(len(week), "reel") if week else "Nothing planned this week"
        if self.film:
            self.film.dispose()
        self.film = rs.RS.planFilm(self.dom_nodes["film"], json.dumps({"days": days, "reels": week}))

    def week_click(self, event):
        self.monday = self.monday + datetime.timedelta(days=7 * int(event.currentTarget.getAttribute("data-step")))
        self._draw_week()

    # ---- posting days
    def _draw_days(self):
        self.days_panel.items = [{"key": "day", "value": i, "label": DAYS[i], "on": i in self.days} for i in range(7)]

    def _day_chip(self, key, value, **event_args):
        self.days = [d for d in self.days if d != value] if value in self.days else sorted(self.days + [value])
        state.store_set("rs-plan-days", rs.js_value(self.days))
        k = state.focus_key()
        self._draw_days()
        state.refocus(self.days_panel, k)

    @handle("spread_button", "click")
    def spread_button_click(self, **event_args):
        start, time = str(self.dom_nodes["start"].value or ""), str(self.dom_nodes["time"].value or "")
        if not self.days or not start or not time:
            state.toast("Pick a start date, a time and at least one day.", "error")
            return
        state.store_set("rs-plan-time", time)
        todo = sorted(self._waiting(), key=lambda r: -(r.get("score") or 0))
        room = self._room(len(todo))
        if room <= 0:
            return
        taken = [r["post"]["at"][:10] for r in self._planned()]
        d, now = when(start + "T" + time[:5]), datetime.datetime.now()
        n = 0
        self.spread_button.enabled = False
        try:
            for r in todo[:room]:
                while d.weekday() not in self.days or d <= now or stamp(d)[:10] in taken:
                    d += datetime.timedelta(days=1)
                self._save(r, dict(r.get("post") or {}, at=stamp(d)))
                taken.append(stamp(d)[:10])
                n += 1
        except Exception as e:
            state.toast(rs.message(e), "error")
        self.spread_button.enabled = True
        if n:
            state.toast("%s planned." % state.plural(n, "reel"), "ok")
        self.load()

    def _room(self, wanted):
        """How many more reels may get a time. Shows the offer (once) when the free plan is full."""
        if lifetime.unlocked():
            return wanted
        left = FREE_PLANNED - len(self._planned())
        if wanted > left:
            lifetime.offer(FEATURE)
        return max(0, left)

    # ---- one reel
    def _save(self, reel, post):
        rs.db("saveClip", reel["id"], {"post": post})
        reel["post"] = post

    def _row_save(self, reel, post, **event_args):
        new = bool(post.get("at")) and not (reel.get("post") or {}).get("at")
        if new and self._room(1) <= 0:
            self.draw()
            return
        try:
            self._save(reel, post)
        except Exception as e:
            state.toast(rs.message(e), "error")
        self.draw()

    @handle("ics_button", "click")
    def ics_button_click(self, **event_args):
        events = []
        for r in sorted(self._planned(), key=lambda x: x["post"]["at"]):
            text = "\n\n".join([t for t in (r["post"].get("caption"), r["post"].get("hashtags")) if t])
            events.append({"id": r["id"], "title": r["title"], "at": r["post"]["at"], "text": text})
        rs.RS.downloadIcs(json.dumps(events))
        state.toast("Open the downloaded file to add %s to your calendar." % state.plural(len(events), "reminder"), "ok")
