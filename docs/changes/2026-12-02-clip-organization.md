# Organize a saved browser clip (#930)

Keep one-click capture. The toolbar popup edits the newly created memo. Page notifications open the same editor in an extension popup so notebook names stay inside the extension. Use the notebook list and the memo metadata PATCH endpoint. Send only changed notebook or tags. A failed update leaves the clip saved and edits available for retry.

Acceptance covers switching notebooks, adding and removing tags (including all tags), and Chrome and Firefox builds with the Firefox gesture-bound permission request. The change can be reverted in the extension alone.
