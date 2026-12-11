import { Fragment } from 'react'
import { personParts } from './people'
import styles from './page.module.css'

type Props = { people: string[]; names: ReadonlyMap<string, string>; preferNames: boolean }

export default function PeopleNames({ people, names, preferNames }: Props) {
  return people.map((raw, index) => {
    const { name, address } = personParts(raw, names, preferNames)
    return (
      <Fragment key={`${address}-${index}`}>
        {index > 0 && ', '}
        {name ? (
          <>
            {name}
            <span className={styles.nameAddress}> ({address})</span>
          </>
        ) : (
          address
        )}
      </Fragment>
    )
  })
}
