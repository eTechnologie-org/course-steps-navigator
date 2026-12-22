# Course Steps Navigator for LearnDash

A WordPress plugin that adds a **Course navigation** panel to the block editor for LearnDash lessons and topics: the full course outline with progress, the status of every step (done, empty, editing), **Save and next** and **Next empty**.

Made for filling in a course skeleton one step at a time, without going back to the course builder.

- User guide: [docs/user-guide.md](docs/user-guide.md)
- WordPress.org readme: [readme.txt](readme.txt)

## Requirements

- WordPress 6.3+, PHP 7.4+
- LearnDash LMS (active)
- Block editor

## Development

No build step: the editor script uses `wp.element.createElement` directly.

Translations live in `languages/`. After changing strings, regenerate the template with WP-CLI:

```
wp i18n make-pot . languages/course-steps-navigator.pot
```

Release packages are built with `git archive`, so only committed files are shipped.

## License

GPLv2 or later. Made by [eTechnologie](https://etechnologie.pl/en/).

Course Steps Navigator is an independent add-on. It is not affiliated with or endorsed by LearnDash.
