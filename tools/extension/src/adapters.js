// One adapter per site: where the posts are, what text each one shows, and which element to hide.
// A plain script that defines globalThis.SpoilerShieldAdapters.
//
// Selector policy: stable attributes first (data-testid, data-e2e, ARIA roles, custom element
// names, documented attributes), class names only where a site offers nothing else. Every
// selector here was last checked against the fixtures in test/fixtures on 2026-12-10, NOT against
// the live sites; the README's selector table rates how fragile each one is.
//
// Adapter fields:
//   posts     CSS selector for post containers
//   text(el)  the text to match: the post's own words, alt text and titles, not its chrome
//   target(el) the element to hide (default: el)
//   nested    true when posts contain other posts that are judged separately (Reddit comments);
//             otherwise a match inside a nested container counts for the outer post
(function (g) {
  "use strict";

  const SEP = "\n";

  // Block elements and line breaks separate words. textContent alone would glue "talk</p><p>Iron"
  // into one token, and innerText would force a layout on every post.
  const BLOCK = new Set(["P", "DIV", "BR", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE",
    "SECTION", "ARTICLE", "HEADER", "FOOTER", "TR", "TD", "TH", "PRE", "FIGCAPTION", "DD", "DT", "HR"]);

  const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);

  function textOf(el) {
    if (!el) return "";
    let out = "";
    const walk = (n) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += c.data;
        else if (c.nodeType === 1 && !SKIP.has(c.tagName)) {
          const block = BLOCK.has(c.tagName);
          if (block) out += "\n";
          walk(c);
          if (block) out += "\n";
        }
      }
    };
    walk(el);
    return out;
  }

  // Joins the text of the first-level matches of `sel` inside el, plus alt and title attributes of
  // `attrSel` (images, links), skipping duplicates.
  function collect(el, sel, attrSel) {
    const parts = [];
    const seen = new Set();
    const push = (s) => {
      const t = (s || "").trim();
      if (t && !seen.has(t)) { seen.add(t); parts.push(t); }
    };
    if (sel) for (const n of el.querySelectorAll(sel)) push(textOf(n));
    if (attrSel) {
      for (const n of el.querySelectorAll(attrSel)) {
        push(n.getAttribute("alt"));
        push(n.getAttribute("title"));
        push(n.getAttribute("aria-label"));
      }
    }
    return parts.join(SEP);
  }

  const X = {
    id: "x",
    hosts: ["x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com"],
    // article[data-testid="tweet"]: each post in timelines, threads, search and profiles.
    posts: 'article[data-testid="tweet"]',
    text(el) {
      // tweetText also covers quoted posts; card.wrapper is a link card's title and description;
      // tweetPhoto alt text is the image description.
      return collect(el, '[data-testid="tweetText"], [data-testid="card.wrapper"]',
        '[data-testid="tweetPhoto"] img[alt]');
    },
    // The article itself is hidden, not its cellInnerDiv: the timeline positions cells
    // absolutely, so the placard has to live inside the cell, next to the article.
  };

  const BLUESKY = {
    id: "bluesky",
    hosts: ["bsky.app"],
    // Feed items and thread items carry the author in their test id.
    posts: '[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]',
    text(el) {
      const t = collect(el, '[data-testid="postText"]', 'img[alt]');
      // Without postText (layout change), fall back to every auto-direction text block.
      return t || collect(el, '[dir="auto"]');
    },
  };

  const THREADS = {
    id: "threads",
    hosts: ["threads.net", "threads.com"],
    // Threads has no test ids. data-pressable-container marks each post card in feeds and
    // threads; it is the most stable hook available but it is an internal attribute.
    posts: 'div[data-pressable-container="true"]',
    text(el) {
      return collect(el, 'span[dir="auto"]', 'img[alt]');
    },
  };

  const REDDIT = {
    id: "reddit",
    hosts: ["reddit.com", "old.reddit.com", "new.reddit.com", "sh.reddit.com"],
    nested: true,
    // shreddit-post / shreddit-comment are the custom elements of the current Reddit web app;
    // .thing[data-type] is old.reddit.com.
    posts: 'shreddit-post, shreddit-comment, .thing[data-type="link"], .thing[data-type="comment"]',
    text(el) {
      const tag = el.tagName.toLowerCase();
      if (tag === "shreddit-post") {
        const parts = [el.getAttribute("post-title") || ""];
        parts.push(collect(el, '[slot="title"], [slot="text-body"]', 'img[alt]'));
        return parts.filter(Boolean).join(SEP);
      }
      if (tag === "shreddit-comment") {
        // Only this comment's own body, not its replies (they are judged on their own).
        const own = [...el.children].filter((c) => c.getAttribute("slot") === "comment");
        return own.map(textOf).join(SEP);
      }
      if (el.getAttribute("data-type") === "link") {
        return collect(el, "a.title, .usertext-body");
      }
      const entry = [...el.children].find((c) => c.classList && c.classList.contains("entry"));
      return entry ? collect(entry, ".usertext-body") : "";
    },
  };

  const YOUTUBE = {
    id: "youtube",
    hosts: ["youtube.com", "m.youtube.com"],
    // YouTube's custom elements: video tiles in home, search, sidebar, channel grids and Shorts
    // shelves, the new lockup view model, comments, and the title block of the watch page.
    posts: [
      "ytd-rich-item-renderer", "ytd-video-renderer", "ytd-compact-video-renderer",
      "ytd-grid-video-renderer", "ytd-reel-item-renderer", "ytd-playlist-renderer",
      "yt-lockup-view-model", "ytm-shorts-lockup-view-model",
      "ytd-comment-view-model", "ytd-comment-renderer", "ytd-watch-metadata",
    ].join(", "),
    text(el) {
      return collect(el,
        "#video-title, #content-text, h1, h3, #description-inline-expander, .yt-lockup-metadata-view-model__title",
        "a#video-title-link, a#video-title, a.yt-lockup-metadata-view-model__title");
    },
  };

  const MASTODON = {
    id: "mastodon",
    hosts: ["mastodon.social"],
    // Mastodon's web client: .status (feeds) and .detailed-status (an opened post);
    // .status__content holds the content warning and the post text.
    posts: ".status, .detailed-status",
    text(el) {
      return collect(el, ".status__content, .spoiler-text", ".media-gallery img[alt], .media-gallery__item img[alt]");
    },
    target(el) {
      return el.closest("article") || el;
    },
  };

  const TIKTOK = {
    id: "tiktok",
    hosts: ["tiktok.com"],
    // data-e2e attributes are TikTok's own test hooks.
    posts: [
      '[data-e2e="recommend-list-item-container"]', '[data-e2e="user-post-item"]',
      '[data-e2e="search_top-item"]', '[data-e2e="search-card-desc"]',
      '[data-e2e="comment-level-1"]', '[data-e2e="comment-level-2"]',
    ].join(", "),
    text(el) {
      const e2e = el.getAttribute("data-e2e") || "";
      if (e2e.startsWith("comment-level") || e2e === "search-card-desc") return textOf(el);
      return collect(el, '[data-e2e="video-desc"], [data-e2e="browse-video-desc"], [data-e2e="search-card-video-caption"]',
        "img[alt]");
    },
    target(el) {
      const e2e = el.getAttribute("data-e2e") || "";
      if (e2e.startsWith("comment-level")) {
        // The comment's row has only generated class names; the item container is the closest
        // ancestor whose class mentions CommentItem, else the parent element.
        return el.closest('[class*="CommentItem"], [class*="CommentObject"]') || el.parentElement || el;
      }
      return el;
    },
  };

  const INSTAGRAM = {
    id: "instagram",
    hosts: ["instagram.com"],
    // Instagram's class names are generated. Feed posts are <article> elements and captions sit
    // in auto-direction spans; this includes user names and counters, so it is off by default.
    posts: "article",
    text(el) {
      return collect(el, 'h1, span[dir="auto"]', "img[alt]");
    },
  };

  const GENERIC = {
    id: "generic",
    hosts: [],
    // For sites the user adds: anything marked up as an article, ARIA article or comment.
    posts: 'article, [role="article"], [itemtype*="Comment"], [itemtype*="SocialMediaPosting"]',
    text(el) {
      return textOf(el);
    },
  };

  const ALL = [X, BLUESKY, THREADS, REDDIT, YOUTUBE, MASTODON, TIKTOK, INSTAGRAM];
  const BY_ID = Object.fromEntries([...ALL, GENERIC].map((a) => [a.id, a]));

  function hostMatches(hostname, host) {
    return hostname === host || hostname.endsWith("." + host);
  }

  // Picks the adapter for a host name given the settings; null when the extension should do
  // nothing there. testSite (test builds only) forces an adapter for local fixture pages.
  function forHost(hostname, settings, testSite) {
    const h = String(hostname || "").toLowerCase().replace(/^www\./, "");
    if (testSite && BY_ID[testSite]) return BY_ID[testSite];
    const s = settings || {};
    const sites = s.sites || {};
    for (const a of ALL) {
      if (a.hosts.some((host) => hostMatches(h, host))) return sites[a.id] === false ? null : a;
    }
    if ((s.mastodonHosts || []).some((host) => hostMatches(h, host))) return sites.mastodon === false ? null : MASTODON;
    if (s.genericEnabled && (s.genericHosts || []).some((host) => hostMatches(h, host))) return GENERIC;
    return null;
  }

  function targetOf(adapter, el) {
    return adapter.target ? adapter.target(el) : el;
  }

  g.SpoilerShieldAdapters = { ALL, BY_ID, GENERIC, forHost, targetOf, collect };
})(globalThis);
