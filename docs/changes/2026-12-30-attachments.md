# #1346 Multiple attachments
The count scrolls away, gaps open the viewer and dialogs translate twice. Keep the count outside the list as the sole viewer trigger. Center shared dialogs with fade and zoom. Preserve uploads, permissions and data behavior. Check five files, 80px low rows, gaps and another dialog on Web and macOS.

Reduce spacing below 216px and use two rows for preview and actions below a container width of 125px. Focus the viewer title initially so the first image tooltip cannot cover it or consume Escape. Keep upload at the list end. Web and macOS Electron development builds passed five-file, 80px, low/medium/high, gap, keyboard and insert-left dialog checks. Trash exercised the Web read-only path. Cross-account sharing remains untested.

Review count spacing at normal width and hit targets for short and long filenames at 80px in low rows. Limit changes to attachment layout and gap test targeting. Preserve column widths, file actions and scrolling. Verify with cell, table and window screenshots on both platforms.

PR #1348 review found that compact single rows squeeze thumbnails to 22×32px. Narrow only action buttons to keep previews at 32×32px. The preview and three actions require 98px. With five attachments a 124px container leaves only 97.69px, so the two-row breakpoint increases by 1px. Verify 80px image and file rows, the 124–215px range and 240px on Web and macOS Electron.
