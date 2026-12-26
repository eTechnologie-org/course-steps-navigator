/**
 * Course Steps Navigator: course outline panel in the lesson and topic editor.
 *
 * Adds a PluginSidebar with the progress of the course, the list of its steps and
 * two actions: "Save and next" and "Next empty".
 *
 * PHP passes the outline as window.csnavData. The status of the edited step comes
 * from the "csnav_empty" REST field, so it stays correct after every save.
 * Plain wp.element.createElement, no JSX, so no build step is required.
 */
( function ( wp, data ) {
	'use strict';

	if ( ! data || ! wp.editor || ! wp.editor.PluginSidebar ) {
		return;
	}

	const { createElement: el, Fragment, useEffect, useRef, useState } = wp.element;
	const { Button, VisuallyHidden } = wp.components;
	const { dispatch, select, subscribe, useSelect } = wp.data;
	const { PluginSidebar, PluginSidebarMoreMenuItem } = wp.editor;
	const { __, _n, sprintf } = wp.i18n;

	const SIDEBAR = 'csnav/csnav-sidebar';
	const STORAGE_KEY = 'csnavOpen';
	const NOTICE_ID = 'csnav-not-saved';
	const META_BOX_FORMS = 'form[class*="metabox-location-"]';

	const icon = el(
		'svg',
		{ width: 24, height: 24, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': true, focusable: false },
		el( 'path', {
			fill: 'currentColor',
			d: 'M4 5h2v2H4V5zm4 .25h12v1.5H8v-1.5zM4 11h2v2H4v-2zm4 .25h12v1.5H8v-1.5zM4 17h2v2H4v-2zm4 .25h12v1.5H8v-1.5z',
		} )
	);

	/* ---------------------------------------------------------------- *
	 * LearnDash settings (meta boxes).
	 * The editor neither marks them as unsaved nor reports a failed save,
	 * so both are tracked here.
	 * ---------------------------------------------------------------- */

	/** Settings as last saved, or null until the user touches them. */
	let savedSettings = null;

	/** Whether the last meta box request failed, and the number of that request. */
	let settingsFailed = false;
	let lastRequest = 0;

	/** Whether the last savePost() call saved the post. */
	let isPostSaved = false;

	/**
	 * Serializes all meta box forms.
	 *
	 * @return {string} Current values of the settings.
	 */
	function readSettings() {
		if ( window.tinyMCE ) {
			window.tinyMCE.triggerSave();
		}
		return Array.from( document.querySelectorAll( META_BOX_FORMS ), ( form ) =>
			new URLSearchParams( new FormData( form ) ).toString()
		).join( '&' );
	}

	/**
	 * Remembers the settings right before the user touches them for the first time.
	 *
	 * @param {Element} target Element that is about to be used.
	 */
	function rememberSettings( target ) {
		if ( savedSettings === null && target.closest && target.closest( META_BOX_FORMS ) ) {
			savedSettings = readSettings();
		}
	}

	/**
	 * Whether the user changed the settings since they were last saved.
	 *
	 * @return {boolean} True when there are unsaved settings.
	 */
	const hasUnsavedSettings = () => savedSettings !== null && savedSettings !== readSettings();

	document.addEventListener( 'pointerdown', ( event ) => rememberSettings( event.target ), true );
	document.addEventListener( 'focusin', ( event ) => rememberSettings( event.target ), true );
	// A visual editor is an iframe: a click into it only takes the focus away from this window.
	window.addEventListener( 'blur', () => setTimeout( () => rememberSettings( document.activeElement ), 0 ) );

	window.addEventListener( 'beforeunload', ( event ) => {
		if ( hasUnsavedSettings() ) {
			event.preventDefault();
			event.returnValue = '';
		}
	} );

	wp.apiFetch.use( ( options, next ) => {
		if ( ! options.url || options.url !== window._wpMetaBoxUrl ) {
			return next( options );
		}

		// Compare with what is being sent now: the user may type on while it is being saved.
		const sent = readSettings();
		const id = ++lastRequest;
		settingsFailed = false;

		const request = next( options );
		request.then(
			() => {
				// A late response to an older request must not replace newer settings.
				if ( id === lastRequest && savedSettings !== null ) {
					savedSettings = sent;
				}
			},
			() => {
				if ( id === lastRequest ) {
					settingsFailed = true;
				}
			}
		);
		return request;
	} );

	// Runs only after a successful save. didPostSaveRequestSucceed() is not enough:
	// it stays true when another plugin stops the save in the "editor.preSavePost" filter.
	wp.hooks.addAction(
		'editor.savePost',
		'csnav/post-saved',
		( post, options ) => {
			if ( ! options || ! options.isAutosave ) {
				isPostSaved = true;
			}
		},
		999
	);

	/**
	 * Resolves once neither the post (also an autosave) nor its meta boxes are being saved.
	 *
	 * @return {Promise<void>} Promise without a value.
	 */
	async function savingFinished() {
		const isSaving = () => select( 'core/editor' ).isSavingPost() || select( 'core/edit-post' ).isSavingMetaBoxes();
		// The meta box request starts right after the post request: give it one tick.
		const nextTick = () => new Promise( ( resolve ) => setTimeout( resolve, 0 ) );

		await nextTick();
		while ( isSaving() ) {
			await new Promise( ( resolve ) => {
				const unsubscribe = subscribe( () => {
					if ( ! isSaving() ) {
						unsubscribe();
						resolve();
					}
				} );
			} );
			await nextTick();
		}
	}

	/**
	 * Saves the step together with its LearnDash settings.
	 *
	 * @return {Promise<boolean>} False when anything was not saved.
	 */
	async function saveStep() {
		const editor = select( 'core/editor' );
		const { createErrorNotice, removeNotice } = dispatch( 'core/notices' );

		// The editor refuses to save while another save (e.g. an autosave) is running.
		await savingFinished();
		removeNotice( NOTICE_ID );

		if ( ! editor.isEditedPostSaveable() ) {
			// WordPress does not save a post without a title, an excerpt and content.
			if ( ! editor.isEditedPostDirty() && ! hasUnsavedSettings() ) {
				return true;
			}
			createErrorNotice(
				__( 'The step was not saved, because it has no title and no content. Add a title and try again.', 'course-steps-navigator' ),
				{ id: NOTICE_ID }
			);
			return false;
		}

		// Meta box changes do not make the post dirty, so with meta boxes always save.
		if ( ! editor.isEditedPostDirty() && ! select( 'core/edit-post' ).hasMetaBoxes() ) {
			return true;
		}

		isPostSaved = false;
		settingsFailed = false;
		await dispatch( 'core/editor' ).savePost();
		if ( ! isPostSaved || ! editor.didPostSaveRequestSucceed() ) {
			return false; // The editor shows its own error notice.
		}

		await savingFinished();
		if ( settingsFailed ) {
			createErrorNotice(
				__( 'The step was saved, but its LearnDash settings were not. Try again before you open the next step.', 'course-steps-navigator' ),
				{ id: NOTICE_ID }
			);
			return false;
		}
		return true;
	}

	/* ---------------------------------------------------------------- *
	 * Outline.
	 * ---------------------------------------------------------------- */

	/**
	 * Whether an outline item counts in the progress: a lesson or a topic that the user
	 * may view. Section headings have no page of their own and quizzes have no content to fill.
	 *
	 * @param {Object} item Outline item.
	 * @return {boolean} True for a lesson or a topic with a known status.
	 */
	const isStep = ( item ) => ! item.isHidden && ( item.type === 'lesson' || item.type === 'topic' );

	/**
	 * Finds the step to open after the current one.
	 *
	 * @param {Object[]} steps     Lessons and topics only.
	 * @param {boolean}  onlyEmpty Look for empty steps only, from the top again when needed.
	 * @return {string} URL, or an empty string.
	 */
	function nextStepUrl( steps, onlyEmpty ) {
		const index = steps.findIndex( ( step ) => step.id === data.currentId );
		const after = steps.slice( index + 1 );
		const queue = onlyEmpty ? after.concat( steps.slice( 0, index ) ).filter( ( step ) => step.empty ) : after;
		const next = queue.find( ( step ) => step.editUrl );
		return next ? next.editUrl : '';
	}

	/**
	 * Turns the flat outline into sections > lessons > topics and quizzes > quizzes of a topic.
	 *
	 * @param {Object[]} outline Flat outline.
	 * @return {Object[]} Sections; the first one may have no title.
	 */
	function groupOutline( outline ) {
		const sections = [ { title: '', items: [] } ];
		outline.forEach( ( item ) => {
			if ( item.type === 'section' ) {
				sections.push( { title: item.title, items: [] } );
				return;
			}
			// Every item directly follows its parent or the other children of that parent.
			let { items } = sections[ sections.length - 1 ];
			const depth = { topic: 1, quiz: 1, 'topic-quiz': 2 }[ item.type ] || 0;
			for ( let level = 0; level < depth && items.length; level++ ) {
				items = items[ items.length - 1 ].children;
			}
			items.push( { item, children: [] } );
		} );
		return sections.filter( ( section ) => section.title || section.items.length );
	}

	function Row( { item } ) {
		const isCurrent = item.id === data.currentId;
		const isLink = ! isCurrent && !! item.editUrl;
		let state = 'is-filled';
		let label = __( 'has content', 'course-steps-navigator' );
		if ( item.isHidden ) {
			state = 'is-private';
			label = __( 'no access', 'course-steps-navigator' );
		} else if ( ! isStep( item ) ) {
			state = 'is-quiz';
			label = __( 'quiz', 'course-steps-navigator' );
		} else if ( item.empty ) {
			state = 'is-empty';
			label = __( 'empty', 'course-steps-navigator' );
		}

		const name = item.isHidden ? __( 'Hidden step', 'course-steps-navigator' ) : item.title || __( '(no title)', 'course-steps-navigator' );

		return el(
			isLink ? 'a' : 'span',
			{
				className: 'csnav__row ' + state + ( isCurrent ? ' is-current' : '' ) + ( isLink ? '' : ' is-static' ),
				href: isLink ? item.editUrl : undefined,
				'aria-current': isCurrent ? 'page' : undefined,
			},
			el( 'span', { className: 'csnav__dot', 'aria-hidden': true } ),
			el( 'span', { className: 'csnav__name' }, name ),
			el( 'span', { className: 'csnav__tag' }, isCurrent ? __( 'editing', 'course-steps-navigator' ) : label ),
			isCurrent && el( VisuallyHidden, null, label )
		);
	}

	function List( { items, isNested } ) {
		return el(
			'ol',
			{ className: 'csnav__list' + ( isNested ? ' csnav__list--nested' : '' ), role: 'list' },
			items.map( ( { item, children } ) =>
				el( 'li', { key: item.id }, el( Row, { item } ), children.length > 0 && el( List, { items: children, isNested: true } ) )
			)
		);
	}

	function Outline( { outline } ) {
		const ref = useRef( null );

		useEffect( () => {
			const current = ref.current && ref.current.querySelector( '[aria-current]' );
			if ( current ) {
				current.scrollIntoView( { block: 'center' } );
			}
		}, [] );

		return el(
			'nav',
			{ ref, className: 'csnav__tree', 'aria-label': __( 'Course steps', 'course-steps-navigator' ) },
			groupOutline( outline ).map( ( section, i ) =>
				el(
					Fragment,
					{ key: i },
					section.title && el( 'h3', { className: 'csnav__section' }, section.title ),
					el( List, { items: section.items } )
				)
			)
		);
	}

	function Panel() {
		const [ isBusy, setBusy ] = useState( false );
		const { isEmptyNow, isLocked } = useSelect( ( registrySelect ) => {
			const editor = registrySelect( 'core/editor' );
			return {
				isEmptyNow: editor.getCurrentPost().csnav_empty,
				isLocked: editor.isPostSavingLocked(),
			};
		}, [] );

		const outline = data.outline.map( ( item ) =>
			item.id === data.currentId && typeof isEmptyNow === 'boolean' ? { ...item, empty: isEmptyNow } : item
		);
		const steps = outline.filter( isStep );
		const filled = steps.filter( ( step ) => ! step.empty ).length;
		const remaining = steps.length - filled;
		const nextUrl = nextStepUrl( steps, false );
		const nextEmptyUrl = nextStepUrl( steps, true );

		let saveLabel = __( 'Save', 'course-steps-navigator' );
		if ( isBusy ) {
			saveLabel = __( 'Saving…', 'course-steps-navigator' );
		} else if ( nextUrl ) {
			saveLabel = __( 'Save and next', 'course-steps-navigator' );
		} else if ( data.builderUrl ) {
			saveLabel = __( 'Save and open course builder', 'course-steps-navigator' );
		}

		async function onSave() {
			const target = nextUrl || data.builderUrl;
			let isLeaving = false;
			setBusy( true );
			wp.a11y.speak( __( 'Saving…', 'course-steps-navigator' ) );
			try {
				isLeaving = ( await saveStep() ) && !! target;
			} finally {
				// When leaving, the button stays busy until the next page loads. If the user
				// stops that in the browser warning, it has to work again.
				setTimeout( () => setBusy( false ), isLeaving ? 3000 : 0 );
			}
			if ( isLeaving ) {
				window.location.assign( target );
			}
		}

		return el(
			'div',
			{ className: 'csnav csnav--sidebar' },
			el(
				'div',
				{ className: 'csnav__head' },
				el( 'p', { className: 'csnav__course' }, data.courseTitle ),
				el(
					'p',
					{ className: 'csnav__progrow', id: 'csnav-progress' },
					/* translators: 1: number of steps with content, 2: number of all steps. */
					sprintf( __( '%1$d of %2$d steps have content', 'course-steps-navigator' ), filled, steps.length )
				),
				el( 'progress', { className: 'csnav__bar', value: filled, max: steps.length, 'aria-labelledby': 'csnav-progress' } ),
				el(
					'p',
					{ className: remaining ? 'csnav__todo' : 'csnav__alldone' },
					remaining
						? /* translators: %d: number of empty steps. */
						  sprintf( _n( '%d step to fill', '%d steps to fill', remaining, 'course-steps-navigator' ), remaining )
						: __( 'All steps filled', 'course-steps-navigator' )
				),
				el(
					Button,
					{
						variant: 'primary',
						className: 'csnav__btn',
						isBusy,
						disabled: isBusy || isLocked,
						accessibleWhenDisabled: true,
						onClick: onSave,
					},
					saveLabel
				),
				nextEmptyUrl && el( Button, { variant: 'secondary', className: 'csnav__btn', href: nextEmptyUrl }, __( 'Next empty', 'course-steps-navigator' ) )
			),
			el( Outline, { outline } ),
			data.builderUrl && el( 'a', { className: 'csnav__builder', href: data.builderUrl }, __( 'Open course builder', 'course-steps-navigator' ) )
		);
	}

	/**
	 * Reads or stores whether the user closed the panel. Storage may be blocked.
	 *
	 * @param {string} [value] '1' (open) or '0' (closed); without it the value is read.
	 * @return {?string} Stored value.
	 */
	function panelState( value ) {
		try {
			if ( value ) {
				window.localStorage.setItem( STORAGE_KEY, value );
			}
			return window.localStorage.getItem( STORAGE_KEY );
		} catch ( error ) {
			return null;
		}
	}

	/** Whether the sidebar opens next to the editor and not over it. */
	const isWideScreen = () => window.matchMedia( '(min-width: 782px)' ).matches;

	function CourseNav() {
		const active = useSelect( ( registrySelect ) => registrySelect( 'core/edit-post' ).getActiveGeneralSidebarName(), [] );
		const previous = useRef( null );
		const isRestored = useRef( false );

		// Every step is a new page load: open the panel again unless the user closed it.
		// "active" is undefined until the editor has set its default sidebar, so the panel
		// is opened after that. It turns undefined again when the preferences of a new user
		// arrive late from the server and reset the sidebar: then the panel is opened once more.
		// On small screens it would cover the editor.
		useEffect( () => {
			if ( active === undefined ) {
				isRestored.current = false;
			} else if ( ! isRestored.current ) {
				isRestored.current = true;
				if ( panelState() !== '0' && isWideScreen() ) {
					dispatch( 'core/edit-post' ).openGeneralSidebar( SIDEBAR );
				}
			}
		}, [ active ] );

		useEffect( () => {
			if ( active === SIDEBAR ) {
				panelState( '1' );
			} else if ( active === null && previous.current && isWideScreen() ) {
				panelState( '0' ); // On a small screen the editor closes every sidebar by itself.
			}
			previous.current = active;
		}, [ active ] );

		const title = __( 'Course navigation', 'course-steps-navigator' );
		return el(
			Fragment,
			null,
			el( PluginSidebarMoreMenuItem, { target: 'csnav-sidebar', icon }, title ),
			el( PluginSidebar, { name: 'csnav-sidebar', title, icon }, el( Panel ) )
		);
	}

	wp.plugins.registerPlugin( 'csnav', { icon, render: CourseNav } );
} )( window.wp, window.csnavData );
