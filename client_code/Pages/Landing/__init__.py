from anvil import *
import anvil.js

from ._anvil_designer import LandingTemplate
from ... import lifetime, rs, state

# The app's video on the Addanapp YouTube channel (APP_MAKER/youtube/manifest.json), shown in the Watch section.
YT_VIDEO = "3VenmH4-jqk"
# The step-by-step how-to video (APP_MAKER/youtube/watch_both.py), the second frame in the Watch section.
YT_HOWTO = "186daL9Krts"


class Landing(LandingTemplate):
    """#landing (Persuade; also "About" for members): the pitch, the sample episode as a strip of film with the reels cut
    from it (RS.filmDemo), how it works, a drawn example of speaker follow (RS.follow.demo), a line to edit by its words (RS.wordDemo), the plan, features, questions, videos. Static copy lives in the template."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        if state.me():
            self.dom_nodes["cta_text"].textContent = "Open the Studio"
        self.dom_nodes["yt_cover"].addEventListener("click", self._play)
        self.dom_nodes["yt_cover_howto"].addEventListener("click", self._play_howto)
        self._drawn = False

    @handle("", "show")
    def form_show(self, **event_args):
        if self._drawn:
            return
        self._drawn = True
        rs.RS.follow.demo(self.dom_nodes["follow"])
        rs.RS.wordDemo(self.dom_nodes["words"])
        rs.RS.filmDemo(self.dom_nodes["film"])
        if lifetime.gate_on():
            self.dom_nodes["price_text"].textContent = (
                "Making and exporting reels is free, with no watermark. One payment of $%s, once, adds batch export, "
                "one-tap removal of ums and repeats, a posting plan for every reel, the episode kit as one .zip and more than two shows." % lifetime.status().get("price"))

    @handle("sample_button", "click")
    def sample_button_click(self, **event_args):
        rs.start_sample()

    def _play(self, event):
        """Swap the video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_VIDEO + '?autoplay=1&rel=0&playsinline=1" '
            'title="Reelstuber video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')


    def _play_howto(self, event):
        """Swap the how-to video's cover for YouTube's player (privacy-enhanced); nothing loads from YouTube before this click."""
        self.dom_nodes["yt_frame_howto"].innerHTML = (
            '<iframe src="https://www.youtube-nocookie.com/embed/' + YT_HOWTO + '?autoplay=1&rel=0&playsinline=1" '
            'title="Reelstuber how-to video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen '
            'referrerpolicy="strict-origin-when-cross-origin"></iframe>')