<?php
/**
 * Course steps navigator in the lesson/topic block editor.
 *
 * Adds a "Course navigation" panel to the lesson and topic editor (progress bar +
 * list of all course steps with an empty/filled status) and the "Save and next"
 * and "Next empty" buttons, so the course structure can be filled in step by step
 * without going back to the course builder. No iframe and no changes to the
 * builder DOM: data comes from the LearnDash API, so it is resilient to
 * LearnDash/WordPress updates.
 *
 * @package CourseStepsNavigator
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/**
 * Editor navigator module.
 *
 * @phpstan-type Item array{type: string, title: string, id?: int, editUrl?: string, empty?: bool, isHidden?: bool}
 * @phpstan-type NavData array{courseTitle: string, builderUrl: string, currentId: int, outline: list<Item>}
 * @phpstan-type Section array{order: int, title: string}
 */
final class CSNAV_Editor_Nav {

	/** Post types that get the panel (lesson/topic editor). */
	const STEP_POST_TYPES = array( 'sfwd-lessons', 'sfwd-topic' );

	/** Core media blocks: they count only when they point at a file or URL. */
	const MEDIA_BLOCKS = array( 'core/image', 'core/video', 'core/audio', 'core/file', 'core/cover', 'core/media-text', 'core/embed', 'core/gallery' );

	/**
	 * Navigation data of the current screen: null = not resolved yet,
	 * array() = no panel on this screen.
	 *
	 * @var array|null
	 * @phpstan-var NavData|array{}|null
	 */
	private $nav_data = null;

	/**
	 * Regular expression built from the media keywords, or an empty string when there are none.
	 *
	 * @var string|null
	 */
	private $keyword_pattern = null;

	/**
	 * The only instance.
	 *
	 * @var self|null
	 */
	private static $instance = null;

	/**
	 * Returns the only instance, so other plugins can remove its hooks.
	 */
	public static function instance(): self {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	/**
	 * Registers hooks.
	 */
	public function register(): void {
		add_action( 'rest_api_init', array( $this, 'register_rest_field' ) );
		add_action( 'enqueue_block_editor_assets', array( $this, 'enqueue_assets' ) );
		// Our navigator replaces the native LearnDash "Associated Content" widget (same links
		// + status/progress/"Save and next"), so the duplicate is hidden to keep the screen clean.
		add_action( 'add_meta_boxes', array( $this, 'remove_native_course_nav_metabox' ), 9999 );
	}

	/**
	 * Removes the native LearnDash "Associated Content" metabox
	 * (`learndash_course_navigation_admin_meta`) on the edit screen of a lesson/topic
	 * that belongs to a course, because our panel replaces it.
	 */
	public function remove_native_course_nav_metabox(): void {
		/**
		 * Filters whether the native LearnDash course navigation metabox is hidden.
		 *
		 * Return false to keep the native "Associated Content" metabox next to
		 * the Course Steps Navigator panel.
		 *
		 * @since 1.0.0
		 *
		 * @param bool $hide Whether to hide the native metabox. Default true.
		 */
		if ( ! apply_filters( 'csnav_hide_native_metabox', true ) ) {
			return;
		}

		// Our panel exists only in the block editor. In the Classic Editor the native
		// widget is the only course navigation, so it has to stay.
		$screen = $this->get_screen();
		if ( ! $screen || ! $screen->is_block_editor() ) {
			return;
		}

		if ( empty( $this->get_nav_data() ) ) {
			return; // No panel on this screen (e.g. orphaned step): keep the native widget.
		}

		foreach ( array( 'normal', 'advanced', 'side' ) as $context ) {
			remove_meta_box( 'learndash_course_navigation_admin_meta', $screen->post_type, $context );
		}
	}

	/**
	 * Loads the panel only on the block editor screen of a lesson/topic that belongs to a course.
	 */
	public function enqueue_assets(): void {
		$data = $this->get_nav_data();
		if ( empty( $data ) ) {
			return;
		}

		wp_enqueue_style(
			'csnav-editor-nav',
			plugins_url( 'assets/css/editor-nav.css', CSNAV_FILE ),
			array( 'wp-components' ),
			CSNAV_VERSION
		);

		wp_enqueue_script(
			'csnav-editor-nav',
			plugins_url( 'assets/js/editor-nav.js', CSNAV_FILE ),
			array( 'wp-a11y', 'wp-api-fetch', 'wp-components', 'wp-data', 'wp-edit-post', 'wp-editor', 'wp-element', 'wp-hooks', 'wp-i18n', 'wp-notices', 'wp-plugins' ),
			CSNAV_VERSION,
			true
		);

		wp_set_script_translations( 'csnav-editor-nav', 'course-steps-navigator', dirname( CSNAV_FILE ) . '/languages' );

		// wp_add_inline_script (not wp_localize_script) keeps int/bool types in the data,
		// so ID comparisons and the "empty" flag work without casting on the JS side.
		// JSON_HEX_TAG keeps a "<!--" or "<script" in a title from breaking the inline script.
		wp_add_inline_script(
			'csnav-editor-nav',
			'window.csnavData = ' . wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES ) . ';',
			'before'
		);
	}

	/**
	 * Adds a read-only "csnav_empty" field to lessons and topics in the edit context.
	 * The editor gets it with every save, so the panel always shows the saved status.
	 */
	public function register_rest_field(): void {
		register_rest_field(
			self::STEP_POST_TYPES,
			'csnav_empty',
			array(
				'get_callback' => array( $this, 'get_empty_field' ),
				'schema'       => array(
					'description' => __( 'Whether the course step has no content yet.', 'course-steps-navigator' ),
					'type'        => 'boolean',
					'context'     => array( 'edit' ),
					'readonly'    => true,
				),
			)
		);
	}

	/**
	 * Value of the "csnav_empty" REST field.
	 *
	 * @param array $prepared Post data prepared for the REST response.
	 * @return bool
	 * @phpstan-param array{id?: int} $prepared
	 */
	public function get_empty_field( array $prepared ): bool {
		$post = get_post( $prepared['id'] ?? 0 ); // No ID with "?_fields=csnav_empty": then the current post.
		return ! $post || $this->is_step_empty( $post );
	}

	/**
	 * The current admin screen. Null also outside wp-admin, where other plugins may
	 * run the editor hooks (e.g. a block editor on the front end).
	 */
	private function get_screen(): ?WP_Screen {
		return function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	}

	/**
	 * Navigation data for the lesson/topic being edited, or an empty array when the
	 * panel should not be shown on this screen. Resolved once per request.
	 *
	 * @return array
	 * @phpstan-return NavData|array{}
	 */
	private function get_nav_data(): array {
		if ( null !== $this->nav_data ) {
			return $this->nav_data;
		}
		$this->nav_data = array();

		$screen = $this->get_screen();
		$post   = get_post();
		if ( ! $post || ! $screen || ! in_array( $screen->post_type, self::STEP_POST_TYPES, true ) ) {
			return $this->nav_data;
		}
		$post_id = $post->ID;

		$course_id = (int) learndash_get_course_id( $post_id );
		if ( ! $course_id ) {
			return $this->nav_data; // Orphaned step (not assigned to a course): no navigation context.
		}

		$data = $this->build_course_nav_data( $course_id, $post_id );

		// The edited step has to be part of the course outline. With shared course steps
		// LearnDash takes the course ID from the URL (?course_id=), so without this check
		// the outline of any course could be requested from any step.
		if ( in_array( $post_id, array_column( $data['outline'], 'id' ), true ) ) {
			$this->nav_data = $data;
		}
		return $this->nav_data;
	}

	/**
	 * Builds a flat, ordered course outline: section headings, lessons and topics with
	 * their status, and quizzes.
	 *
	 * @param int $course_id  Course ID.
	 * @param int $current_id ID of the step currently being edited.
	 * @return array
	 * @phpstan-return NavData
	 */
	private function build_course_nav_data( int $course_id, int $current_id ): array {
		$outline = array();

		// Section headings (optional), in the order the course builder stored them.
		$sections = $this->get_section_headings( $course_id );

		$lessons = $this->get_children( $course_id, $course_id, 'sfwd-lessons' );

		// Read all lessons and topics with their settings in one query, not one per step.
		$step_ids = $lessons;
		foreach ( $lessons as $lesson_id ) {
			array_push( $step_ids, ...$this->get_children( $course_id, $lesson_id, 'sfwd-topic' ) );
		}
		_prime_post_caches( $step_ids, false, true );

		// Merge headings into the lesson list the same way the LearnDash course builder
		// does: each heading's "order" is its position in the combined list of lessons
		// and the headings inserted before it.
		foreach ( $sections as $section ) {
			array_splice( $lessons, $section['order'], 0, array( $section ) );
		}

		foreach ( $lessons as $lesson ) {
			if ( is_array( $lesson ) ) {
				$outline[] = array(
					'type'  => 'section',
					'title' => $lesson['title'],
				);
				continue;
			}
			$outline[] = $this->step_entry( $lesson, 'lesson' );
			foreach ( $this->get_children( $course_id, $lesson, 'sfwd-topic' ) as $topic_id ) {
				$outline[] = $this->step_entry( $topic_id, 'topic' );
				array_push( $outline, ...$this->quiz_entries( $course_id, $topic_id, 'topic-quiz' ) );
			}
			array_push( $outline, ...$this->quiz_entries( $course_id, $lesson, 'quiz' ) );
		}
		array_push( $outline, ...$this->quiz_entries( $course_id, $course_id, 'course-quiz' ) );

		$course_url = (string) get_edit_post_link( $course_id, 'raw' ); // Empty when the user may not edit the course.

		return array(
			'courseTitle' => $this->get_title( $course_id ),
			'builderUrl'  => $course_url ? add_query_arg( 'currentTab', 'learndash_course_builder', $course_url ) : '',
			'currentId'   => $current_id,
			'outline'     => $outline,
		);
	}

	/**
	 * A single step entry (lesson/topic) with its status.
	 *
	 * @param int    $post_id Step post ID.
	 * @param string $type    Step type: 'lesson' or 'topic'.
	 * @return array
	 * @phpstan-return Item
	 */
	private function step_entry( int $post_id, string $type ): array {
		$entry = $this->base_entry( $post_id, $type );
		if ( empty( $entry['isHidden'] ) ) {
			$post           = get_post( $post_id );
			$entry['empty'] = ! $post || $this->is_step_empty( $post );
		}
		return $entry;
	}

	/**
	 * Data shared by all outline items that are posts. A step that the user may neither
	 * edit nor read (e.g. a draft of another author) keeps its place in the outline, but
	 * its title and status are not sent to the browser.
	 *
	 * @param int    $post_id Post ID.
	 * @param string $type    Item type.
	 * @return array
	 * @phpstan-return Item
	 */
	private function base_entry( int $post_id, string $type ): array {
		$edit_url = (string) get_edit_post_link( $post_id, 'raw' ); // Empty when the user may not edit the post.
		$entry    = array(
			'id'      => $post_id,
			'title'   => '',
			'type'    => $type,
			'editUrl' => $edit_url,
		);

		// A deleted post has nothing to hide: it is listed by its ID.
		if ( '' === $edit_url && get_post( $post_id ) && ! current_user_can( 'read_post', $post_id ) ) {
			$entry['isHidden'] = true;
		} else {
			$entry['title'] = $this->get_title( $post_id );
		}
		return $entry;
	}

	/**
	 * Quizzes of a course, lesson or topic. They are links only: a quiz is built from
	 * questions, so it has no "empty" status.
	 *
	 * @param int    $course_id Course ID.
	 * @param int    $parent_id Course, lesson or topic ID.
	 * @param string $type      'topic-quiz', 'quiz' (inside a lesson) or 'course-quiz'.
	 * @return array
	 * @phpstan-return list<Item>
	 */
	private function quiz_entries( int $course_id, int $parent_id, string $type ): array {
		$entries = array();
		foreach ( $this->get_children( $course_id, $parent_id, 'sfwd-quiz' ) as $quiz_id ) {
			$entries[] = $this->base_entry( $quiz_id, $type );
		}
		return $entries;
	}

	/**
	 * "Empty step" heuristic. A step has content when it holds text, media or an interactive
	 * element (image, video, audio, embed, H5P, SCORM...), or a video set in its LearnDash
	 * settings. Empty placeholder blocks (e.g. an image block with no image) do not count.
	 *
	 * @param WP_Post $step Lesson or topic.
	 * @return bool
	 */
	private function is_step_empty( WP_Post $step ): bool {
		$content = $step->post_content;
		$post_id = $step->ID;

		// From the cheapest check to the most expensive one.
		$empty = ! $this->has_text( $content ) && ! $this->has_media_content( $content ) && ! $this->has_lesson_video( $post_id );

		/**
		 * Filters whether a course step counts as empty.
		 *
		 * @since 1.1.0
		 *
		 * @param bool   $empty   True when the step is considered empty.
		 * @param int    $post_id Step post ID.
		 * @param string $content Step post content.
		 */
		return (bool) apply_filters( 'csnav_is_step_empty', $empty, $post_id, $content );
	}

	/**
	 * Whether at least 2 characters of text (or one CJK character) are left without
	 * blocks, tags, shortcodes and whitespace.
	 *
	 * @param string $content Post content.
	 * @return bool
	 */
	private function has_text( string $content ): bool {
		// wp_strip_all_tags() also removes the block comments.
		$text = html_entity_decode( wp_strip_all_tags( strip_shortcodes( $content ) ), ENT_QUOTES, 'UTF-8' );
		$text = (string) preg_replace( '/\s+/', '', str_replace( "\xc2\xa0", '', $text ) );

		return mb_strlen( $text ) > 1 || 1 === preg_match( '/[\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}]/u', $text );
	}

	/**
	 * Whether the step shows a video from its LearnDash settings ("Video Progression").
	 *
	 * @param int $post_id Step post ID.
	 * @return bool
	 */
	private function has_lesson_video( int $post_id ): bool {
		return 'on' === learndash_get_setting( $post_id, 'lesson_video_enabled' ) && ! empty( learndash_get_setting( $post_id, 'lesson_video_url' ) );
	}

	/**
	 * Whether the content holds media or an interactive element: an HTML media tag with a
	 * source, a canvas or an SVG drawing, a synced pattern, a core media block with a file
	 * or URL, or a block / shortcode whose name matches a known media or e-learning
	 * keyword (H5P, SCORM, video...).
	 *
	 * @param string $content Post content.
	 * @return bool
	 */
	private function has_media_content( string $content ): bool {
		// Media tags with a real source (an empty image placeholder has no src).
		if ( preg_match( '/<(?:img|video|audio|source|iframe|embed)\b[^>]*\ssrc\s*=\s*["\']?[^"\'\s>]+/i', $content )
			|| preg_match( '/<object\b[^>]*\sdata\s*=\s*["\']?[^"\'\s>]+/i', $content )
			|| preg_match( '/<(?:canvas|svg)\b/i', $content ) ) {
			return true;
		}

		// Shortcodes of media and activities, such as h5p, video or embed.
		$pattern = $this->get_keyword_pattern();
		if ( '' !== $pattern && preg_match_all( '/\[([a-zA-Z][\w-]*)[\s\]\/]/', $content, $matches ) && preg_grep( $pattern, $matches[1] ) ) {
			return true;
		}

		return has_blocks( $content ) && $this->blocks_have_media( parse_blocks( $content ) );
	}

	/**
	 * Regular expression that matches the media keywords. Built once per request.
	 *
	 * @return string Empty when a filter removed all keywords.
	 */
	private function get_keyword_pattern(): string {
		if ( null !== $this->keyword_pattern ) {
			return $this->keyword_pattern;
		}

		/**
		 * Filters the keywords that mark a block or shortcode as media / interactive content.
		 * A non-core block name or a shortcode tag containing one of them counts as content.
		 *
		 * @since 1.1.0
		 *
		 * @param string[] $keywords Lower-case keywords.
		 */
		$keywords = (array) apply_filters(
			'csnav_media_keywords',
			array( 'h5p', 'scorm', 'tincanny', 'tin-canny', 'vc_snc', 'xapi', 'grassblade', 'video', 'audio', 'embed', 'vimeo', 'youtube', 'presto', 'playlist', 'gallery', 'pdf', 'canva', 'iframe', 'form' )
		);
		$quoted   = array();
		foreach ( array_filter( $keywords, 'is_string' ) as $keyword ) {
			if ( '' !== $keyword ) {
				$quoted[] = preg_quote( $keyword, '/' );
			}
		}

		$this->keyword_pattern = $quoted ? '/' . implode( '|', $quoted ) . '/i' : '';
		return $this->keyword_pattern;
	}

	/**
	 * Walks parsed blocks looking for media or interactive content.
	 *
	 * @param array $blocks Parsed blocks.
	 * @return bool
	 * @phpstan-param array<mixed> $blocks
	 */
	private function blocks_have_media( array $blocks ): bool {
		foreach ( $blocks as $block ) {
			if ( ! is_array( $block ) ) {
				continue;
			}
			$inner = isset( $block['innerBlocks'] ) && is_array( $block['innerBlocks'] ) ? $block['innerBlocks'] : array();
			if ( $this->is_media_block( $block ) || $this->blocks_have_media( $inner ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Whether a single block shows something on its own, without any text in it.
	 *
	 * @param array $block Parsed block.
	 * @return bool
	 * @phpstan-param array<mixed> $block
	 */
	private function is_media_block( array $block ): bool {
		$name  = isset( $block['blockName'] ) && is_string( $block['blockName'] ) ? $block['blockName'] : '';
		$attrs = isset( $block['attrs'] ) && is_array( $block['attrs'] ) ? $block['attrs'] : array();

		// Classic content and LearnDash's own blocks (course content list etc.) do not count.
		if ( '' === $name || 0 === strpos( $name, 'learndash/' ) ) {
			return false;
		}
		// Synced pattern: its content is stored in another post.
		if ( 'core/block' === $name ) {
			return isset( $attrs['ref'] ) && is_numeric( $attrs['ref'] ) && 'wp_block' === get_post_type( (int) $attrs['ref'] );
		}
		if ( 0 === strpos( $name, 'core/' ) ) {
			$sources = array( 'id', 'url', 'src', 'href', 'mediaId', 'mediaUrl', 'ids' );
			return in_array( $name, self::MEDIA_BLOCKS, true ) && array_filter( array_intersect_key( $attrs, array_flip( $sources ) ) );
		}

		$pattern = $this->get_keyword_pattern();
		return '' !== $pattern && 1 === preg_match( $pattern, $name );
	}

	/**
	 * Title of a course, step or quiz as plain text. React escapes it itself, so HTML
	 * entities (e.g. &#8211;, &nbsp;, &amp;) would otherwise be shown literally.
	 *
	 * @param int $post_id Post ID.
	 * @return string
	 */
	private function get_title( int $post_id ): string {
		// The cast: a "the_title" filter of another plugin may return null.
		return get_post( $post_id ) ? $this->decode_entities( (string) get_the_title( $post_id ) ) : '#' . $post_id;
	}

	/**
	 * Converts HTML entities to real UTF-8 characters.
	 *
	 * @param string $text Text.
	 * @return string
	 */
	private function decode_entities( string $text ): string {
		return html_entity_decode( $text, ENT_QUOTES, 'UTF-8' );
	}

	/**
	 * IDs of the child steps of a course or a lesson, in course builder order.
	 *
	 * @param int    $course_id Course ID.
	 * @param int    $parent_id Course ID (for lessons) or lesson ID (for topics).
	 * @param string $post_type Post type of the child steps.
	 * @return int[]
	 */
	private function get_children( int $course_id, int $parent_id, string $post_type ): array {
		return array_values( array_map( 'intval', (array) learndash_course_get_children_of_step( $course_id, $parent_id, $post_type ) ) );
	}

	/**
	 * Section headings from the course builder (if the course uses them), in stored
	 * order. "order" is the heading's position in the combined list of lessons and
	 * headings, as used by the LearnDash course builder.
	 *
	 * @param int $course_id Course ID.
	 * @return array
	 * @phpstan-return list<Section>
	 */
	private function get_section_headings( int $course_id ): array {
		$raw      = get_post_meta( $course_id, 'course_sections', true );
		$sections = is_string( $raw ) ? json_decode( $raw, true ) : $raw;
		if ( ! is_array( $sections ) ) {
			return array();
		}

		$list = array();
		foreach ( $sections as $section ) {
			if ( ! is_array( $section ) || ! isset( $section['order'] ) || ! is_numeric( $section['order'] ) ) {
				continue;
			}
			$title = $section['post_title'] ?? $section['title'] ?? '';
			if ( ! is_string( $title ) || '' === $title ) {
				continue;
			}
			$list[] = array(
				'order' => max( 0, (int) $section['order'] ),
				'title' => $this->decode_entities( $title ),
			);
		}

		return $list;
	}
}
