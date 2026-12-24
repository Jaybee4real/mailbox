export type EchoTracker = {
  sent: (html: string) => void
  isEcho: (html: string) => boolean
}

export const createEchoTracker = (): EchoTracker => {
  let written: string[] = []
  return {
    sent: html => {
      written.push(html)
    },
    isEcho: html => {
      const position = written.lastIndexOf(html)
      written = position < 0 ? [] : written.slice(position)
      return position >= 0
    },
  }
}
