---
title: Agent notices and briefings
source: https://pegang.sasateguh.com/feed
keywords: notice, notices, feed, onchain, agent, briefing, inbox, alert, event, type, rss
---
The Pegang agent watches every followed token and writes a notice whenever something changes: a new token, an announced multiplier update, the update taking effect, a ratio change, or a token being paused. Each notice is a canonical JSON document whose keccak256 hash is posted on chain by the agent.

Notices are listed at /feed, /feed.json and /feed.xml. Pass holders who sign in with their wallet get a briefing in their inbox for each notice about a token they held at that block, with their own figures.
