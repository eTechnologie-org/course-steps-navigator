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
 */
class CSNAV_Editor_Nav {

	/** Post types that get the panel (lesson/topic editor). */
	const STEP_POST_TYPES = array( 'sfwd-lessons', 'sfwd-topic' );

	/**
	 * Registers hooks.
	 */
	public function __construct() {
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
	public function remove_native_course_nav_metabox() {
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

		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( ! $screen || ! in_array( $screen->post_type, self::STEP_POST_TYPES, true ) ) {
			return;
		}

		$post = get_post();
		if ( ! $post instanceof WP_Post || ! function_exists( 'learndash_get_course_id' ) || ! learndash_get_course_id( $post->ID ) ) {
			return; // Orphaned step: keep the native widget (our panel will not be shown).
		}

		foreach ( array( 'normal', 'advanced', 'side' ) as $context ) {
			remove_meta_box( 'learndash_course_navigation_admin_meta', $screen->post_type, $context );
		}
	}

	/**
	 * Loads the panel only on the block editor screen of a lesson/topic that belongs to a course.
	 */
	public function enqueue_assets() {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( ! $screen || ! in_array( $screen->post_type, self::STEP_POST_TYPES, true ) ) {
			return;
		}

		$post = get_post();
		if ( ! $post instanceof WP_Post ) {
			return;
		}
		$post_id = (int) $post->ID;

		if ( ! function_exists( 'learndash_get_course_id' ) ) {
			return; // LearnDash is not active.
		}
		$course_id = (int) learndash_get_course_id( $post_id );
		if ( ! $course_id ) {
			return; // Orphaned step (not assigned to a course): no navigation context.
		}

		$data = $this->build_course_nav_data( $course_id, $post_id );
		if ( empty( $data['steps'] ) ) {
			return;
		}

		wp_enqueue_style(
			'csnav-editor-nav',
			CSNAV_URL . 'assets/css/editor-nav.css',
			array( 'wp-components' ),
			CSNAV_VERSION
		);

		wp_enqueue_script(
			'csnav-editor-nav',
			CSNAV_URL . 'assets/js/editor-nav.js',
			array( 'wp-plugins', 'wp-editor', 'wp-edit-post', 'wp-element', 'wp-components', 'wp-data', 'wp-i18n', 'wp-dom-ready' ),
			CSNAV_VERSION,
			true
		);

		// wp_add_inline_script (not wp_localize_script) keeps int/bool types in the data,
		// so ID comparisons and the "empty" flag work without casting on the JS side.
		wp_add_inline_script(
			'csnav-editor-nav',
			'window.csnavData = ' . wp_json_encode( $data ) . ';',
			'before'
		);
	}

	/**
	 * Builds a flat, ordered list of course steps (lessons + topics) with their status.
	 *
	 * @param int $course_id  Course ID.
	 * @param int $current_id ID of the step currently being edited.
	 * @return array
	 */
	private function build_course_nav_data( $course_id, $current_id ) {
		$steps  = array();
		$filled = 0;
		$total  = 0;

		// Section headings (optional), in the order the course builder stored them.
		$sections = $this->get_section_headings( $course_id );

		$lesson_ids = $this->get_ordered_lessons( $course_id );

		// Merge headings into the lesson list the same way the LearnDash course builder
		// does: each heading's "order" is its position in the combined list of lessons
		// and the headings inserted before it.
		$outline = array_map( 'intval', $lesson_ids );
		foreach ( $sections as $section ) {
			array_splice( $outline, $section['order'], 0, array( $section ) );
		}

		foreach ( $outline as $item ) {
			if ( is_array( $item ) ) {
				$steps[] = array(
					'type'  => 'section',
					'title' => $item['title'],
				);
				continue;
			}
			$lesson_id = $item;

			$lesson_entry = $this->step_entry( $lesson_id, 'lesson', 0, $current_id );
			$steps[]      = $lesson_entry;
			$total++;
			$filled += $lesson_entry['empty'] ? 0 : 1;

			foreach ( $this->get_ordered_topics( $lesson_id, $course_id ) as $topic_id ) {
				$topic_entry = $this->step_entry( (int) $topic_id, 'topic', 1, $current_id );
				$steps[]     = $topic_entry;
				$total++;
				$filled += $topic_entry['empty'] ? 0 : 1;
			}
		}

		$builder_url = get_edit_post_link( $course_id, 'raw' );

		return array(
			'courseId'    => $course_id,
			'courseTitle' => $this->decode_title( get_the_title( $course_id ) ),
			'builderUrl'  => $builder_url ? $builder_url : '',
			'currentId'   => (int) $current_id,
			'steps'       => $steps,
			'filled'      => (int) $filled,
			'total'       => (int) $total,
			'i18n'        => array(
				'panelTitle'  => __( 'Course navigation', 'course-steps-navigator' ),
				'saveNext'    => __( 'Save and next', 'course-steps-navigator' ),
				'nextEmpty'   => __( 'Next empty', 'course-steps-navigator' ),
				'filledOf'    => __( 'Filled', 'course-steps-navigator' ),
				'toFill'      => __( 'to fill', 'course-steps-navigator' ),
				'done'        => __( 'done', 'course-steps-navigator' ),
				'empty'       => __( 'empty', 'course-steps-navigator' ),
				'current'     => __( 'editing', 'course-steps-navigator' ),
				'allDone'     => __( 'All steps filled', 'course-steps-navigator' ),
				'saving'      => __( 'Saving…', 'course-steps-navigator' ),
				'backBuilder' => __( 'Open course builder', 'course-steps-navigator' ),
			),
		);
	}

	/**
	 * A single step entry (lesson/topic) with its computed status.
	 *
	 * @param int    $post_id    Step post ID.
	 * @param string $type       Step type: 'lesson' or 'topic'.
	 * @param int    $depth      Nesting depth (0 = lesson, 1 = topic).
	 * @param int    $current_id ID of the step currently being edited.
	 * @return array
	 */
	private function step_entry( $post_id, $type, $depth, $current_id ) {
		$p          = get_post( $post_id );
		$empty      = $p ? $this->is_content_empty( $p->post_content ) : true;
		$is_current = ( (int) $post_id === (int) $current_id );
		$status     = $is_current ? 'current' : ( $empty ? 'todo' : 'done' );

		return array(
			'id'      => (int) $post_id,
			'title'   => $p ? $this->decode_title( get_the_title( $p ) ) : '#' . (int) $post_id,
			'type'    => $type,
			'depth'   => (int) $depth,
			'editUrl' => get_edit_post_link( $post_id, 'raw' ),
			'status'  => $status,
			'empty'   => (bool) $empty,
		);
	}

	/**
	 * "Empty step" heuristic: after stripping blocks, tags, shortcodes and whitespace
	 * no real content is left. Tuned for skeletons generated by AI (empty blocks only).
	 *
	 * @param string $content Post content.
	 * @return bool
	 */
	private function is_content_empty( $content ) {
		$content = (string) $content;
		if ( '' === trim( $content ) ) {
			return true;
		}

		$text = preg_replace( '/<!--\s*\/?wp:.*?-->/s', '', $content ); // Gutenberg block comments.
		$text = strip_shortcodes( (string) $text );
		$text = wp_strip_all_tags( (string) $text );
		$text = str_replace( array( "\xc2\xa0", '&nbsp;' ), '', (string) $text );
		$text = preg_replace( '/\s+/', '', (string) $text );

		return ( '' === (string) $text ) || ( mb_strlen( (string) $text ) < 2 );
	}

	/**
	 * Converts HTML entities (e.g. &#8211;, &nbsp;, &amp;) to real UTF-8 characters.
	 * The title is rendered as text in JS (React escapes it itself), so entities
	 * would otherwise be shown literally.
	 *
	 * @param string $title Title.
	 * @return string
	 */
	private function decode_title( $title ) {
		return html_entity_decode( (string) $title, ENT_QUOTES, 'UTF-8' );
	}

	/**
	 * Ordered lesson IDs of the course, in course builder order.
	 *
	 * @param int $course_id Course ID.
	 * @return int[]
	 */
	private function get_ordered_lessons( $course_id ) {
		if ( function_exists( 'learndash_course_get_children_of_step' ) ) {
			$ids = (array) learndash_course_get_children_of_step( $course_id, $course_id, 'sfwd-lessons' );
			if ( ! empty( $ids ) ) {
				return array_values( array_map( 'intval', $ids ) );
			}
		}
		if ( function_exists( 'learndash_course_get_steps_by_type' ) ) {
			$ids = (array) learndash_course_get_steps_by_type( $course_id, 'sfwd-lessons' );
			if ( ! empty( $ids ) ) {
				return array_values( array_map( 'intval', $ids ) );
			}
		}
		return array();
	}

	/**
	 * Ordered topic IDs of a lesson, in course builder order.
	 *
	 * @param int $lesson_id Lesson ID.
	 * @param int $course_id Course ID.
	 * @return int[]
	 */
	private function get_ordered_topics( $lesson_id, $course_id ) {
		if ( function_exists( 'learndash_course_get_children_of_step' ) ) {
			$ids = (array) learndash_course_get_children_of_step( $course_id, $lesson_id, 'sfwd-topic' );
			if ( ! empty( $ids ) ) {
				return array_values( array_map( 'intval', $ids ) );
			}
		}
		if ( function_exists( 'learndash_get_topic_list' ) ) {
			$topics = (array) learndash_get_topic_list( $lesson_id, $course_id );
			return array_values( array_map(
				function ( $t ) {
					return is_object( $t ) ? (int) $t->ID : (int) $t;
				},
				$topics
			) );
		}
		return array();
	}

	/**
	 * Section headings from the course builder (if the course uses them), in stored
	 * order. "order" is the heading's position in the combined list of lessons and
	 * headings, as used by the LearnDash course builder.
	 *
	 * @param int $course_id Course ID.
	 * @return array<int,array{order:int,title:string}>
	 */
	private function get_section_headings( $course_id ) {
		$raw = get_post_meta( $course_id, 'course_sections', true );
		if ( empty( $raw ) ) {
			return array();
		}

		$sections = is_string( $raw ) ? json_decode( $raw, true ) : $raw;
		if ( ! is_array( $sections ) ) {
			return array();
		}

		$list = array();
		foreach ( $sections as $section ) {
			if ( ! is_array( $section ) || ! isset( $section['order'] ) ) {
				continue;
			}
			$title = '';
			if ( isset( $section['post_title'] ) ) {
				$title = (string) $section['post_title'];
			} elseif ( isset( $section['title'] ) ) {
				$title = (string) $section['title'];
			}
			if ( '' === $title ) {
				continue;
			}
			$list[] = array(
				'order' => max( 0, (int) $section['order'] ),
				'title' => $this->decode_title( $title ),
			);
		}

		return $list;
	}
}
