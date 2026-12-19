category: fixed
A job whose helper is mid-step when the model gateway goes down now reads "Stalled · model gateway down" on the job page, Home and the Jobs list at once, with a plain card that says why, instead of "Working" until the job fails. Needs wicked-crew with `blockedBy` on `/system` runs; older crews read as before. (Refs wicked-crew#2293)
