<?php
/**
 * Test data for test-saving-access.js (Playground only): a course with quizzes at every
 * level, steps of two authors and an untitled step. Prints the IDs as JSON.
 * With ?login=<user ID> it also logs that user in. Never copy this file to a real site.
 *
 * @package CourseStepsNavigator
 */

require_once __DIR__ . '/../wp-load.php';

header( 'Content-Type: application/json; charset=utf-8' );

if ( isset( $_GET['login'] ) ) {
	wp_set_auth_cookie( (int) $_GET['login'] );
	echo '{}';
	exit;
}

$ids = get_option( 'csnav_access_ids' );
if ( ! $ids ) {
	$author = wp_insert_user( array( 'user_login' => 'csnav-author', 'user_pass' => wp_generate_password(), 'role' => 'author' ) );
	$user   = new WP_User( $author );
	foreach ( array( 'edit_courses', 'edit_published_courses', 'publish_courses' ) as $csnav_cap ) {
		$user->add_cap( $csnav_cap );
	}

	$mk = function ( $type, $title, $status = 'publish', $post_author = 1, $content = '' ) {
		return wp_insert_post( array( 'post_type' => $type, 'post_title' => $title, 'post_status' => $status, 'post_author' => $post_author, 'post_content' => $content ), false );
	};
	add_filter( 'wp_insert_post_empty_content', '__return_false' );

	$ids = array(
		'author'     => $author,
		'admin'      => 1,
		'course'     => $mk( 'sfwd-courses', 'ACC course' ),
		'own'        => $mk( 'sfwd-lessons', 'ACC own lesson', 'publish', $author ),
		'untitled'   => $mk( 'sfwd-lessons', '' ),
		'open'       => $mk( 'sfwd-lessons', 'ACC open lesson' ),
		'topic1'     => $mk( 'sfwd-topic', 'ACC topic one' ),
		'topic2'     => $mk( 'sfwd-topic', 'ACC topic two' ),
		'secret'     => $mk( 'sfwd-lessons', 'ACC secret lesson', 'draft', 1, 'Secret text' ),
		'ownTopic'   => $mk( 'sfwd-topic', 'ACC own topic', 'publish', $author ),
		'quizTopic'  => $mk( 'sfwd-quiz', 'ACC topic quiz' ),
		'quizLesson' => $mk( 'sfwd-quiz', 'ACC lesson quiz' ),
		'quizSecret' => $mk( 'sfwd-quiz', 'ACC secret quiz', 'draft' ),
		'quizCourse' => $mk( 'sfwd-quiz', 'ACC final quiz' ),
	);
	foreach ( $ids as $key => $csnav_id ) {
		if ( ! in_array( $key, array( 'author', 'admin', 'course' ), true ) ) {
			update_post_meta( $csnav_id, 'course_id', $ids['course'] );
		}
	}
	$none = array( 'sfwd-topic' => array(), 'sfwd-quiz' => array() );
	LDLMS_Factory_Post::course_steps( $ids['course'] )->set_steps(
		array(
			'sfwd-lessons' => array(
				$ids['own']      => $none,
				$ids['untitled'] => $none,
				$ids['open']     => array(
					'sfwd-topic' => array(
						$ids['topic1'] => array( 'sfwd-quiz' => array() ),
						$ids['topic2'] => array( 'sfwd-quiz' => array( $ids['quizTopic'] => array() ) ),
					),
					'sfwd-quiz'  => array( $ids['quizLesson'] => array() ),
				),
				$ids['secret']   => array(
					'sfwd-topic' => array( $ids['ownTopic'] => array( 'sfwd-quiz' => array() ) ),
					'sfwd-quiz'  => array( $ids['quizSecret'] => array() ),
				),
			),
			'sfwd-quiz'    => array( $ids['quizCourse'] => array() ),
		)
	);
	update_option( 'csnav_access_ids', $ids );
}
echo wp_json_encode( $ids );
