<?php
/**
 * Plugin Name:       Course Steps Navigator for LearnDash
 * Description:       Adds a course navigation panel to the LearnDash lesson and topic editor, with progress, the status of every step and "Save and next" buttons.
 * Version:           1.1.0
 * Requires at least: 6.3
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

define( 'CSNAV_VERSION', '1.1.0' );
define( 'CSNAV_FILE', __FILE__ );
define( 'CSNAV_PATH', plugin_dir_path( __FILE__ ) );
define( 'CSNAV_URL', plugin_dir_url( __FILE__ ) );

/**
 * Loads the plugin translations bundled in the /languages directory.
 */
function csnav_load_textdomain() {
	load_plugin_textdomain( 'course-steps-navigator', false, dirname( plugin_basename( CSNAV_FILE ) ) . '/languages' );
}
add_action( 'init', 'csnav_load_textdomain' );

require_once CSNAV_PATH . 'includes/class-csnav-editor-nav.php';

new CSNAV_Editor_Nav();

/**
 * Shows an admin notice when LearnDash is not active.
 *
 * Displayed only to users who can activate plugins, and only on the Plugins
 * screen and the Dashboard.
 */
function csnav_learndash_missing_notice() {
	if ( defined( 'LEARNDASH_VERSION' ) || ! current_user_can( 'activate_plugins' ) ) {
		return;
	}

	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( ! $screen || ! in_array( $screen->id, array( 'plugins', 'dashboard' ), true ) ) {
		return;
	}

	printf(
		'<div class="notice notice-warning"><p>%s</p></div>',
		esc_html__( 'Course Steps Navigator requires LearnDash to be installed and active.', 'course-steps-navigator' )
	);
}
add_action( 'admin_notices', 'csnav_learndash_missing_notice' );
