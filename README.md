# Course Steps Navigator for LearnDash

A WordPress plugin that adds a **Course navigation** panel to the block editor for LearnDash lessons and topics: the full course outline with progress and quizzes, the status of every lesson and topic (editing, has content, empty), **Save and next** and **Next empty**.

Made for filling in a course skeleton one step at a time, without going back to the course builder.

- User guide: [docs/user-guide.md](docs/user-guide.md)
- WordPress.org readme: [readme.txt](readme.txt)

## Requirements

- WordPress 6.7+, PHP 7.4+
- LearnDash LMS (active)
- Block editor

Tested with WordPress 6.7 and 7.2, LearnDash 5.1.4 and PHP 8.4.

## Filters

- `csnav_hide_native_metabox` (bool): return `false` to keep LearnDash's native course navigation box.
- `csnav_media_keywords` (string[]): keywords that make a shortcode or a non-core block count as content (H5P, SCORM, video...).
- `csnav_is_step_empty` (bool, `$post_id`, `$content`): final say on whether a step is empty.

```php
add_filter( 'csnav_media_keywords', function ( $keywords ) {
	$keywords[] = 'my-quiz-widget';
	return $keywords;
} );

add_filter( 'csnav_is_step_empty', function ( $empty, $post_id, $content ) {
	return $empty && ! has_post_thumbnail( $post_id );
}, 10, 3 );
```

## Development

No build step: the editor script uses `wp.element.createElement` directly.

The translation template is in `languages/`. Translations are delivered by WordPress.org, so none are bundled; the Polish `.po` in `translations/` is kept for import on translate.wordpress.org and is not in the release package. After changing strings, regenerate the template with WP-CLI:

```
wp i18n make-pot . languages/course-steps-navigator.pot
```

Release packages are built with `git archive`, so only committed files are shipped.

## License

GPLv2 or later. Made by [eTechnologie](https://etechnologie.pl/en/).

Course Steps Navigator is an independent add-on. It is not affiliated with or endorsed by LearnDash.

## Need help with your LearnDash platform?

Course Steps Navigator is made by [eTechnologie](https://etechnologie.pl/en/learndash-care/). We don't just build LearnDash plugins. We keep LearnDash platforms running.

Our team specializes in LearnDash maintenance, security, performance optimization and custom development. Running a LearnDash platform for your business? Let our experts take a look.

**[Get a free LearnDash assessment](https://etechnologie.pl/en/learndash-care/#assessment)** · [Explore our care plans](https://etechnologie.pl/en/learndash-care/#plans) · No admin access required. No obligation.
