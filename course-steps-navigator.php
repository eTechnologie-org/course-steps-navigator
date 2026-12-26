<?php
/**
 * Plugin Name:       Course Steps Navigator for LearnDash
 * Description:       Adds a course navigation panel to the LearnDash lesson and topic editor, with progress, the status of every step and "Save and next" buttons.
 * Version:           1.2.1
 * Requires at least: 6.7
 * Requires PHP:      7.4
 * Author:            eTechnologie
 * Author URI:        https://etechnologie.pl/en/
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       course-steps-navigator
 * Domain Path:       /languages
 *
 * @package CourseStepsNavigator
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

define( 'CSNAV_VERSION', '1.2.1' );
define( 'CSNAV_FILE', __FILE__ );

require_once __DIR__ . '/includes/class-csnav-editor-nav.php';

/**
 * Starts the plugin once LearnDash is loaded; without it only shows a notice.
 */
function csnav_init(): void {
	if ( function_exists( 'learndash_course_get_children_of_step' ) ) {
		CSNAV_Editor_Nav::instance()->register();
	} else {
		add_action( 'admin_notices', 'csnav_learndash_missing_notice' );
	}
}
add_action( 'plugins_loaded', 'csnav_init' );

/**
 * Shows an admin notice when LearnDash is not active.
 *
 * Displayed only to users who can activate plugins, and only on the Plugins
 * screen and the Dashboard.
 */
function csnav_learndash_missing_notice(): void {
	$screen = get_current_screen();
	if ( ! $screen || ! in_array( $screen->id, array( 'plugins', 'dashboard' ), true ) || ! current_user_can( 'activate_plugins' ) ) {
		return;
	}

	printf(
		'<div class="notice notice-warning"><p>%s</p></div>',
		esc_html__( 'Course Steps Navigator requires LearnDash to be installed and active.', 'course-steps-navigator' )
	);
}
