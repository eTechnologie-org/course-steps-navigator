/**
 * Course Steps Navigator - steps navigator in the lesson/topic editor.
 *
 * Renders "Course navigation" in a dedicated slide-out panel with its own icon in
 * the top toolbar (PluginSidebar) + an entry in the "Options" menu; on older
 * WordPress versions without PluginSidebar it falls back to a section in the
 * document sidebar (PluginDocumentSettingPanel).
 * Content: progress bar, list of all steps with an empty/filled status,
 * "Save and next" (saves and moves to the next step) and "Next empty" buttons.
 *
 * Data is injected by PHP as window.csnavData (wp_add_inline_script).
 * No JSX - plain wp.element.createElement, so no build step is required.
 */
( function ( wp ) {
	'use strict';

	if ( ! wp || ! wp.plugins || ! wp.element || ! wp.data || ! window.csnavData ) {
		return;
	}

	var data = window.csnavData;
	var i18n = data.i18n || {};

	var el = wp.element.createElement;
	var Fragment = wp.element.Fragment;
	var useState = wp.element.useState;
	var useRef = wp.element.useRef;
	var useEffect = wp.element.useEffect;
	var registerPlugin = wp.plugins.registerPlugin;
	var Button = wp.components.Button;

	// SlotFills moved from wp.editPost to wp.editor in WP 6.6+ - support both sources.
	function pick( name ) {
		return ( wp.editor && wp.editor[ name ] ) || ( wp.editPost && wp.editPost[ name ] ) || null;
	}
	var PluginSidebar = pick( 'PluginSidebar' );
	var PluginSidebarMoreMenuItem = pick( 'PluginSidebarMoreMenuItem' );
	var PluginDocumentSettingPanel = pick( 'PluginDocumentSettingPanel' );

	if ( ! PluginSidebar && ! PluginDocumentSettingPanel ) {
		return;
	}

	// Icon (checklist) for the pinned button and the menu.
	var icon = el(
		'svg',
		{ width: 24, height: 24, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true' },
		el( 'path', {
			fill: 'currentColor',
			d: 'M4 5h2v2H4V5zm4 .25h12v1.5H8v-1.5zM4 11h2v2H4v-2zm4 .25h12v1.5H8v-1.5zM4 17h2v2H4v-2zm4 .25h12v1.5H8v-1.5z',
		} )
	);

	/** Index of the current step in the flat list (skips section headings). */
	function currentIndex() {
		var current = Number( data.currentId );
		for ( var i = 0; i < data.steps.length; i++ ) {
			if ( data.steps[ i ].id != null && Number( data.steps[ i ].id ) === current ) {
				return i;
			}
		}
		return -1;
	}

	/**
	 * URL of the next step after index `fromIdx`.
	 * onlyEmpty=true -> empty steps only (wrapping around to the start of the list).
	 */
	function nextStepUrl( fromIdx, onlyEmpty ) {
		var i;
		for ( i = fromIdx + 1; i < data.steps.length; i++ ) {
			var s = data.steps[ i ];
			if ( s.type === 'section' || ! s.editUrl ) {
				continue;
			}
			if ( onlyEmpty && ! s.empty ) {
				continue;
			}
			return s.editUrl;
		}
		if ( onlyEmpty ) {
			for ( i = 0; i < fromIdx; i++ ) {
				var t = data.steps[ i ];
				if ( t.type === 'section' || ! t.editUrl ) {
					continue;
				}
				if ( t.empty ) {
					return t.editUrl;
				}
			}
		}
		return '';
	}

	function go( url ) {
		if ( url ) {
			window.location.href = url;
		}
	}

	/** Whether the screen has meta boxes (the LearnDash step settings are meta boxes). */
	function hasMetaBoxes() {
		var ep = wp.data.select( 'core/edit-post' );
		return !! ( ep && ep.hasMetaBoxes && ep.hasMetaBoxes() );
	}

	function isSavingMetaBoxes() {
		var ep = wp.data.select( 'core/edit-post' );
		return !! ( ep && ep.isSavingMetaBoxes && ep.isSavingMetaBoxes() );
	}

	/** Calls `done` once the meta boxes are no longer being saved. */
	function afterMetaBoxes( done ) {
		// The editor starts the meta box request right after the post request;
		// one tick lets that request start before it is checked.
		setTimeout( function () {
			if ( ! isSavingMetaBoxes() ) {
				done();
				return;
			}
			var unsubscribe = wp.data.subscribe( function () {
				if ( ! isSavingMetaBoxes() ) {
					unsubscribe();
					done();
				}
			} );
		}, 0 );
	}

	/**
	 * Saves the current post and navigates to `url` once saving has finished,
	 * including the meta boxes. Without a `url` (last step, no access to the course
	 * builder) it only saves. If the save fails, it stays on the page.
	 */
	function saveAndGo( url, setBusy ) {
		var sel = wp.data.select( 'core/editor' );
		var dispatch = wp.data.dispatch( 'core/editor' );

		var dirty = sel.isEditedPostDirty && sel.isEditedPostDirty();
		// Changes in meta boxes (LearnDash settings) do not mark the post as dirty,
		// so with meta boxes on the screen the step is always saved.
		var needsSave = dirty || hasMetaBoxes();
		// A step with no title and no content cannot be saved by the editor at all.
		var saveable = ! sel.isEditedPostSaveable || sel.isEditedPostSaveable();

		if ( ! needsSave || ! saveable ) {
			go( url );
			return;
		}

		setBusy( true );

		Promise.resolve( dispatch.savePost() ).then(
			function () {
				if ( sel.didPostSaveRequestSucceed && ! sel.didPostSaveRequestSucceed() ) {
					setBusy( false ); // The editor shows its own error notice.
					return;
				}
				afterMetaBoxes( function () {
					if ( url ) {
						go( url );
					} else {
						setBusy( false );
					}
				} );
			},
			function () {
				setBusy( false );
			}
		);
	}

	function StatusTag( status ) {
		var text = status === 'current' ? i18n.current : ( status === 'done' ? i18n.done : i18n.empty );
		return el( 'span', { className: 'csnav__tag csnav__tag--' + status }, text );
	}

	function Row( step, key ) {
		if ( step.type === 'section' ) {
			return el( 'div', { key: key, className: 'csnav__section' }, step.title );
		}

		var isCurrent = step.status === 'current';
		var className = 'csnav__row csnav__row--' + step.status + ( step.depth ? ' is-topic' : '' );

		return el(
			'button',
			{
				key: key,
				type: 'button',
				className: className,
				disabled: isCurrent,
				'aria-current': isCurrent ? 'true' : undefined,
				onClick: function () {
					if ( ! isCurrent ) {
						go( step.editUrl );
					}
				},
			},
			el( 'span', { className: 'csnav__dot', 'aria-hidden': 'true' } ),
			el( 'span', { className: 'csnav__name' }, step.title ),
			StatusTag( step.status )
		);
	}

	/** Steps tree - scrolls the current step into view after mounting. */
	function Tree() {
		var ref = useRef( null );
		useEffect( function () {
			var node = ref.current;
			if ( ! node ) {
				return;
			}
			var cur = node.querySelector( '.csnav__row--current' );
			if ( cur && cur.scrollIntoView ) {
				try {
					cur.scrollIntoView( { block: 'center' } );
				} catch ( e ) {
					cur.scrollIntoView();
				}
			}
		}, [] );

		return el(
			'nav',
			{ ref: ref, className: 'csnav__tree', 'aria-label': i18n.panelTitle },
			data.steps.map( function ( step, i ) {
				return Row( step, step.id ? 's' + step.id : 'x' + i );
			} )
		);
	}

	/**
	 * Panel content. The top section (title + progress + actions) is sticky,
	 * so "Save and next" does not scroll away under the header in longer courses.
	 */
	function body( busy, setBusy ) {
		var idx = currentIndex();
		var progress = data.total > 0 ? Math.round( ( data.filled / data.total ) * 100 ) : 0;
		var remaining = Math.max( 0, data.total - data.filled );

		var nextUrl = nextStepUrl( idx, false );
		var nextEmptyUrl = nextStepUrl( idx, true );
		var saveTarget = nextUrl || data.builderUrl;

		return el(
			Fragment,
			null,
			el(
				'div',
				{ className: 'csnav__head' },
				el( 'div', { className: 'csnav__course' }, data.courseTitle ),
				el(
					'div',
					{ className: 'csnav__prog' },
					el(
						'div',
						{ className: 'csnav__progrow' },
						el( 'span', null, i18n.filledOf ),
						el( 'span', { className: 'csnav__num' }, data.filled + ' / ' + data.total )
					),
					el( 'div', { className: 'csnav__bar' }, el( 'i', { style: { width: progress + '%' } } ) ),
					remaining > 0
						? el( 'div', { className: 'csnav__todo' }, remaining + ' ' + i18n.toFill )
						: el( 'div', { className: 'csnav__alldone' }, i18n.allDone )
				),
				el(
					Button,
					{
						variant: 'primary',
						className: 'csnav__btn csnav__btn--primary',
						isBusy: busy,
						'aria-disabled': busy,
						disabled: busy,
						onClick: function () {
							saveAndGo( saveTarget, setBusy );
						},
					},
					busy ? i18n.saving : i18n.saveNext + ' →'
				),
				nextEmptyUrl
					? el(
							Button,
							{ variant: 'secondary', className: 'csnav__btn', onClick: function () { go( nextEmptyUrl ); } },
							i18n.nextEmpty + ' →'
					  )
					: null
			),
			el( Tree ),
			data.builderUrl
				? el( 'a', { className: 'csnav__builder', href: data.builderUrl }, i18n.backBuilder )
				: null
		);
	}

	function CourseNav() {
		var busyState = useState( false );
		var busy = busyState[ 0 ];
		var setBusy = busyState[ 1 ];

		// Prefer a dedicated panel with its own icon in the top toolbar - visible, not buried
		// under the native document panels (Status, Author etc.).
		if ( PluginSidebar ) {
			return el(
				Fragment,
				null,
				PluginSidebarMoreMenuItem
					? el( PluginSidebarMoreMenuItem, { target: 'csnav-sidebar', icon: icon }, i18n.panelTitle )
					: null,
				el(
					PluginSidebar,
					{ name: 'csnav-sidebar', title: i18n.panelTitle, icon: icon },
					el( 'div', { className: 'csnav csnav--sidebar' }, body( busy, setBusy ) )
				)
			);
		}

		// Fallback for older WP versions without PluginSidebar - a section in the document sidebar.
		return el(
			PluginDocumentSettingPanel,
			{ name: 'csnav-panel', title: i18n.panelTitle, className: 'csnav' },
			body( busy, setBusy )
		);
	}

	registerPlugin( 'csnav', { icon: icon, render: CourseNav } );

	/* ------------------------------------------------------------------ *
	 * Keeping the panel open between steps.
	 * "Save and next" reloads the page, and a plugin panel does not survive
	 * the reload - without this it would have to be opened manually on every
	 * step. The open state is remembered in localStorage and restored on load.
	 * ------------------------------------------------------------------ */
	var SIDEBAR_ID = 'csnav/csnav-sidebar';
	var SCOPE = 'core/edit-post';
	var LS_KEY = 'csnavOpen';

	function activeArea() {
		var iface = wp.data.select( 'core/interface' );
		return iface && iface.getActiveComplementaryArea ? iface.getActiveComplementaryArea( SCOPE ) : null;
	}

	function openOurSidebar() {
		try {
			var di = wp.data.dispatch( 'core/interface' );
			if ( di && di.enableComplementaryArea ) {
				di.enableComplementaryArea( SCOPE, SIDEBAR_ID );
				return;
			}
		} catch ( e ) {}
		try {
			var dp = wp.data.dispatch( 'core/edit-post' );
			if ( dp && dp.openGeneralSidebar ) {
				dp.openGeneralSidebar( SIDEBAR_ID );
			}
		} catch ( e ) {}
	}

	// Whether the user EXPLICITLY closed our panel - only then is it NOT opened by default.
	// No entry (first visit) => open it, so the user does not have to click the icon.
	function userClosed() {
		try {
			return localStorage.getItem( LS_KEY ) === '0';
		} catch ( e ) {
			return false;
		}
	}

	// Persistence: store '1' when our panel is active. Store '0' ONLY when the user
	// closes OUR panel (it was open -> no longer is), never on mount transitions -
	// otherwise a slow editor start would store '0' and permanently suppress default opening.
	function attachPersist( state ) {
		var last = activeArea();
		if ( last === SIDEBAR_ID ) {
			state.opened = true;
		}
		wp.data.subscribe( function () {
			var area = activeArea();
			if ( area === last ) {
				return;
			}
			var wasOurs = ( last === SIDEBAR_ID );
			last = area;
			try {
				if ( area === SIDEBAR_ID ) {
					state.opened = true;
					localStorage.setItem( LS_KEY, '1' );
				} else if ( state.opened || wasOurs ) {
					localStorage.setItem( LS_KEY, '0' );
				}
			} catch ( e ) {}
		} );
	}

	var domReady = wp.domReady || function ( cb ) {
		if ( document.readyState !== 'loading' ) {
			cb();
		} else {
			document.addEventListener( 'DOMContentLoaded', cb );
		}
	};

	domReady( function () {
		var state = { opened: false };

		// Explicitly closed by the user -> only observe, do not force it open.
		if ( userClosed() ) {
			attachPersist( state );
			return;
		}

		// Note: the "active panel" state may already be set to ours while its content is NOT
		// rendered (the SlotFill registers shortly after the editor starts; with large courses
		// mounting takes a while). Keep trying to open it until our panel ACTUALLY appears in the DOM -
		// do not rely on the state. Generous limit (~20 s), so a slow mount does not give up.
		var tries = 0;
		var timer = setInterval( function () {
			tries++;
			if ( document.querySelector( '.csnav--sidebar' ) ) {
				state.opened = true;
				clearInterval( timer );
				attachPersist( state );
				return;
			}
			if ( tries > 80 ) {
				clearInterval( timer );
				attachPersist( state );
				return;
			}
			openOurSidebar();
		}, 250 );
	} );
} )( window.wp );
