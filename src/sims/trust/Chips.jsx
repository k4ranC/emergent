// Toggle chips for choosing which strategies take part.
export default function Chips({ strategies, on, onToggle, min = 2 }) {
  return (
    <div className="pd-chips">
      {strategies.map((s) => {
        const active = on.includes(s.id)
        return (
          <button
            type="button"
            key={s.id}
            className={`pd-chip${active ? ' on' : ''}`}
            title={s.blurb}
            aria-pressed={active}
            onClick={() => (active ? on.length > min && onToggle(on.filter((x) => x !== s.id)) : onToggle([...on, s.id]))}
          >
            <i style={{ background: s.color }} />
            {s.name}
          </button>
        )
      })}
    </div>
  )
}
