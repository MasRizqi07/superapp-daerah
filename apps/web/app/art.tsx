export function Landscape() {
  return (
    <svg viewBox="0 0 680 290" aria-hidden className="land">
      <defs>
        <linearGradient id="mist">
          <stop stopColor="#f7e8ca" />
          <stop offset="1" stopColor="#f7e8ca" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill="#ffb454" d="M640 145a102 102 0 1 0-204 0Z" />
      <path
        fill="#fff8df"
        d="M330 59h111q-8-14-21-10-14-37-40-9-20-6-24 11Z M558 84h122V52q-23-20-41 6-27-11-32 14Z"
      />
      <path
        fill="#8fada2"
        d="M0 196Q125 165 210 100L255 98 375 160 575 98 680 130V290H0"
      />
      <path
        fill="#448574"
        d="M0 240 280 138 380 52 403 61 422 57Q517 138 680 173V290H0"
      />
      <path
        fill="#216054"
        d="M403 61 422 57Q517 138 680 173V290H262L473 154 426 129 445 131 414 101 424 123 388 99 396 112 345 152Z"
      />
      <path fill="#97b94e" d="M0 197Q173 140 386 182T680 138V290H0" />
      <path fill="#477e40" d="M680 172Q565 142 356 215L0 260V290H680" />
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <path
          key={n}
          d={
            "M200 " +
            (200 + n * 23) +
            " Q380 " +
            (152 + n * 20) +
            " 680 " +
            (253 + n * 15)
          }
          stroke={n % 2 ? "#184a38" : "#ffcf62"}
          strokeWidth="13"
          fill="none"
        />
      ))}
      <path fill="#286245" d="M0 178Q230 113 570 290H0" />
      {[0, 1, 2, 3, 4].map((n) => (
        <path
          key={n}
          d={
            "M0 " +
            (186 + n * 15) +
            " Q200 " +
            (115 + n * 24) +
            " " +
            (565 - n * 38) +
            " 295"
          }
          fill="none"
          stroke="#aac44b"
          strokeWidth="10"
        />
      ))}
      {[0, 1, 2].map((n) => (
        <g
          key={n}
          transform={
            "translate(" + (433 + n * 61) + " " + (166 - n * 7) + ") scale(.85)"
          }
        >
          <path fill="#ffeab5" d="M0 0h66v29H0z" />
          <path fill="#cc562e" d="M-8 0 13-27H52L74 0Z" />
          <path
            fill="#164f40"
            d="M13-27 36 0H-8ZM10 10H21V29H10ZM37 9h17v11H37Z"
          />
        </g>
      ))}
      {[0, 1].map((n) => (
        <g
          key={n}
          transform={n ? "translate(604 118) scale(.62)" : "translate(650 66)"}
          fill="#103f34"
        >
          <path d="M-8 230Q-44 116 0 0Q-30 112 8 230Z" />
          <path d="M0 0Q-56-40-91 11Q-48-6 0 0Q-63 8-57 71Q-32 22 0 0Q-16-65-75-54Q-35-40 0 0Q12-54 72-40L0 0Q69-13 70 52Q33 15 0 0Q46 24 20 81Z" />
        </g>
      ))}
      <path fill="url(#mist)" d="M0 0H290V290H0Z" />
    </svg>
  );
}
const colors = [
  ["#e3d8c7", "#35352e", "#fae7bb", "IJEN", "Arabika"],
  ["#f6e5b6", "#ecab32", "#184b32", "AGUNG", "Pisang"],
  ["#f4daba", "#b45010", "#ffe1a5", "MADU", "Hutan Ijen"],
  ["#ead9d2", "#b25542", "#fff1d6", "OSING", "Beras Merah"],
  ["#f4dac5", "#c76130", "#ffe2a6", "LARAS", "Sale Pisang"],
  ["#dce6c8", "#345a40", "#f6dda0", "KELOR", "Teh Daun"],
  ["#ecdeca", "#794b35", "#fff2cc", "AREN", "Gula Semut"],
  ["#f9e5ba", "#da7821", "#fff1cc", "LARAS", "Kacang Oven"],
];
export function Pack({ id }: { id: number }) {
  const [bg, bag, ink, title, detail] = colors[id - 1] ?? colors[0];
  const jar = id === 3;
  return (
    <svg
      className="pack"
      viewBox="0 0 280 195"
      style={{ background: bg }}
      aria-hidden
    >
      <defs>
        <linearGradient id={"shade" + id}>
          <stop stopOpacity=".26" />
          <stop offset=".12" stopColor="white" stopOpacity=".14" />
          <stop offset=".6" stopColor="white" stopOpacity="0" />
          <stop offset=".94" stopOpacity=".22" />
          <stop offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="150" cy="176" rx="63" ry="7" fill="#382210" opacity=".16" />
      <g transform={"rotate(" + (jar ? 0 : id % 2 ? -6 : 6) + " 140 105)"}>
        {jar && (
          <rect x="110" y="18" width="60" height="26" rx="5" fill="#3c3427" />
        )}
        <path
          d={
            jar
              ? "M110 41H170Q186 51 186 69V162Q186 179 170 179H110Q94 179 94 162V69Q94 51 110 41"
              : "M84 22H196L191 51 198 172Q141 183 82 172L89 51Z"
          }
          fill={bag}
        />
        {!jar && (
          <path
            stroke={ink}
            opacity=".42"
            d="M88 30H192M88 35H192M89 48H191M85 166H195"
          />
        )}
        <rect
          x="97"
          y="59"
          rx={jar ? 4 : 1}
          width="86"
          height="95"
          fill={ink}
        />
        <g fill={bag} textAnchor="middle">
          <text x="140" y="75" fontSize="6" letterSpacing="1.4">
            BANYUWANGI
          </text>
          <circle cx="151" cy="91" r="8" />
          <path d="M104 108 125 84 142 102 152 97 176 108Z" />
          <text
            x="140"
            y="127"
            fontSize="17"
            fontWeight="bold"
            fontFamily="Georgia"
          >
            {title}
          </text>
          <text x="140" y="141" fontSize="9">
            {detail}
          </text>
        </g>
        <rect
          x={jar ? 94 : 87}
          y={jar ? 49 : 23}
          width={jar ? 92 : 106}
          height={jar ? 128 : 151}
          rx={jar ? 16 : 4}
          fill={"url(#shade" + id + ")"}
        />
      </g>
    </svg>
  );
}
