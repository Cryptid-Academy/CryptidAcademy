// One toast from an intent's notices. Pay and finished goals are never words (the purse pops and the goal card flashes: KJ, 27 Nov), so what is
// left is rare and short: each as its own sentence.
export function tidyNotices(notices: string[]): string {
  return notices.join(' ')
}
