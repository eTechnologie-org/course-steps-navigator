<?php
/**
 * Empty-step detection cases for Course Steps Navigator (Playground only).
 *
 * Mount this folder into Playground and open /csnav-tests/detect.php: prints a JSON
 * table case -> expected -> actual. Not part of the plugin package (tests/ is export-ignored).
 *
 * @package CourseStepsNavigator
 */

require_once __DIR__ . '/../wp-load.php';

header( 'Content-Type: application/json; charset=utf-8' );

if ( ! class_exists( 'CSNAV_Editor_Nav' ) ) {
	echo wp_json_encode( array( 'error' => 'Course Steps Navigator is not active.' ) );
	exit;
}

$p = function ( $t ) {
	return "<!-- wp:paragraph -->\n<p>$t</p>\n<!-- /wp:paragraph -->";
};

// Case name => array( content, expected status: 'empty' or 'has content' ).
// A real synced pattern: the check looks the referenced post up.
$csnav_pattern_id = (int) wp_insert_post(
	array(
		'post_type'    => 'wp_block',
		'post_status'  => 'publish',
		'post_title'   => 'CSNAV test pattern',
		'post_content' => '<!-- wp:paragraph --><p>Pattern</p><!-- /wp:paragraph -->',
	)
);

$cases = array(
	'empty content'                         => array( '', 'empty' ),
	'empty paragraph blocks only'           => array( "<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>&nbsp;</p>\n<!-- /wp:paragraph -->", 'empty' ),
	'image block placeholder without url'   => array( "<!-- wp:image -->\n<figure class=\"wp-block-image\"><img alt=\"\"/></figure>\n<!-- /wp:image -->", 'empty' ),
	'image block with id + url'             => array( "<!-- wp:image {\"id\":12,\"sizeSlug\":\"large\"} -->\n<figure class=\"wp-block-image size-large\"><img src=\"https://example.com/photo.jpg\" alt=\"\" class=\"wp-image-12\"/></figure>\n<!-- /wp:image -->", 'has content' ),
	'core/video with src'                   => array( "<!-- wp:video {\"id\":15} -->\n<figure class=\"wp-block-video\"><video controls src=\"https://example.com/clip.mp4\"></video></figure>\n<!-- /wp:video -->", 'has content' ),
	'core/embed with YouTube url'           => array( "<!-- wp:embed {\"url\":\"https://www.youtube.com/watch?v=aqz-KE-bpKQ\",\"type\":\"video\",\"providerNameSlug\":\"youtube\",\"responsive\":true} -->\n<figure class=\"wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube\"><div class=\"wp-block-embed__wrapper\">\nhttps://www.youtube.com/watch?v=aqz-KE-bpKQ\n</div></figure>\n<!-- /wp:embed -->", 'has content' ),
	'core/embed placeholder without url'    => array( "<!-- wp:embed /-->", 'empty' ),
	'[h5p id="1"] shortcode alone'          => array( '[h5p id="1"]', 'has content' ),
	'h5p/h5p block with attrs'              => array( '<!-- wp:h5p/h5p {"id":1} /-->', 'has content' ),
	'tincanny/content block'                => array( '<!-- wp:tincanny/content {"itemId":"3"} /-->', 'has content' ),
	'uncanny-learndash-reporting/tincanny'  => array( '<!-- wp:uncanny-learndash-reporting/tincanny {"itemId":"3"} /-->', 'has content' ),
	'[vc_snc] Tin Canny shortcode'          => array( '[vc_snc embed_type="iframe" item_id="3"]', 'has content' ),
	'iframe in core/html'                   => array( "<!-- wp:html -->\n<iframe src=\"https://example.com\" width=\"600\" height=\"400\"></iframe>\n<!-- /wp:html -->", 'has content' ),
	'plain text "Hi there"'                 => array( 'Hi there', 'has content' ),
	'single character "a"'                  => array( $p( 'a' ), 'empty' ),
	'single CJK character'                  => array( $p( '漢' ), 'has content' ),
	'non-breaking spaces as entities'       => array( $p( '&#160;&#xa0;&nbsp;' ), 'empty' ),
	'SVG drawing in core/html'              => array( "<!-- wp:html -->\n<svg viewBox=\"0 0 10 10\"><path d=\"M0 0h10v10z\"/></svg>\n<!-- /wp:html -->", 'has content' ),
	'learndash/ld-course-content alone'     => array( '<!-- wp:learndash/ld-course-content /-->', 'empty' ),
	'kadence row layout, no inner content'  => array( "<!-- wp:kadence/rowlayout {\"uniqueID\":\"_a1b2c3\",\"colLayout\":\"equal\"} -->\n<!-- wp:kadence/column {\"uniqueID\":\"_d4e5f6\"} -->\n<div class=\"wp-block-kadence-column kadence-column_d4e5f6\"><div class=\"kt-inside-inner-col\"></div></div>\n<!-- /wp:kadence/column -->\n<!-- /wp:kadence/rowlayout -->", 'empty' ),
	'synced pattern (core/block with ref)'  => array( '<!-- wp:block {"ref":' . $csnav_pattern_id . '} /-->', 'has content' ),
	'core/block with a deleted pattern'     => array( '<!-- wp:block {"ref":999999} /-->', 'empty' ),
	'core/block without ref'                => array( '<!-- wp:block /-->', 'empty' ),
	'gravityforms/form block'               => array( '<!-- wp:gravityforms/form {"formId":"1"} /-->', 'has content' ),
	'[contact-form-7] shortcode'            => array( '[contact-form-7 id="1" title="Contact"]', 'has content' ),
	'image inside kadence column (nested)'  => array( "<!-- wp:kadence/rowlayout {\"uniqueID\":\"_a1\"} -->\n<!-- wp:kadence/column {\"uniqueID\":\"_b2\"} -->\n<div class=\"wp-block-kadence-column\"><div class=\"kt-inside-inner-col\"><!-- wp:image {\"id\":12} -->\n<figure class=\"wp-block-image\"><img src=\"https://example.com/p.jpg\" alt=\"\"/></figure>\n<!-- /wp:image --></div></div>\n<!-- /wp:kadence/column -->\n<!-- /wp:kadence/rowlayout -->", 'has content' ),
);

$nav    = new CSNAV_Editor_Nav();
$method = new ReflectionMethod( 'CSNAV_Editor_Nav', 'is_step_empty' );
$method->setAccessible( true );

$label = function ( $content ) use ( $nav, $method ) {
	$step = new WP_Post( (object) array( 'ID' => 0, 'post_content' => $content ) );
	return $method->invoke( $nav, $step ) ? 'empty' : 'has content';
};

$rows = array();
$pass = 0;
foreach ( $cases as $name => $case ) {
	$actual = $label( $case[0] );
	$ok     = ( $actual === $case[1] );
	$pass  += $ok ? 1 : 0;
	$rows[] = array(
		'case'     => $name,
		'expected' => $case[1],
		'actual'   => $actual,
		'ok'       => $ok,
	);
}

// Filters.
$kw = function ( $keywords ) {
	$keywords[] = 'my-quiz-widget';
	return $keywords;
};
add_filter( 'csnav_media_keywords', $kw );
$actual = $label( '[my-quiz-widget id="7"]' );
remove_filter( 'csnav_media_keywords', $kw );
$rows[] = array( 'case' => 'csnav_media_keywords adds [my-quiz-widget]', 'expected' => 'has content', 'actual' => $actual, 'ok' => 'has content' === $actual );
$pass  += 'has content' === $actual ? 1 : 0;

add_filter( 'csnav_is_step_empty', '__return_true' );
$actual = $label( $p( 'A full paragraph of text.' ) );
remove_filter( 'csnav_is_step_empty', '__return_true' );
$rows[] = array( 'case' => 'csnav_is_step_empty forces empty', 'expected' => 'empty', 'actual' => $actual, 'ok' => 'empty' === $actual );
$pass  += 'empty' === $actual ? 1 : 0;

echo wp_json_encode(
	array(
		'php'     => PHP_VERSION,
		'version' => defined( 'CSNAV_VERSION' ) ? CSNAV_VERSION : '?',
		'passed'  => $pass,
		'total'   => count( $rows ),
		'rows'    => $rows,
	),
	JSON_PRETTY_PRINT
);
