import { StoryRecapModel, StoryTheme } from '@/utils/recapStory';
import { forwardRef } from 'react';
import { Platform } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
  Line,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

interface RecapStoryCardProps {
  model: StoryRecapModel;
  theme: StoryTheme;
  showAmounts: boolean;
  showCrew: boolean;
  /** Inline base64 data URIs for participant avatars (keeps SVG export self-contained). */
  avatarDataUris?: Record<string, string>;
  /** Display width on screen; exported PNG always renders at full 1080×1920. */
  width: number;
  height: number;
}

const FONT_EXTRA =
  Platform.OS === 'web'
    ? 'PlusJakartaSans-ExtraBold, -apple-system, BlinkMacSystemFont, sans-serif'
    : 'PlusJakartaSans-ExtraBold';
const FONT_BOLD =
  Platform.OS === 'web'
    ? 'PlusJakartaSans-Bold, -apple-system, BlinkMacSystemFont, sans-serif'
    : 'PlusJakartaSans-Bold';
const FONT_SEMI =
  Platform.OS === 'web'
    ? 'PlusJakartaSans-SemiBold, -apple-system, BlinkMacSystemFont, sans-serif'
    : 'PlusJakartaSans-SemiBold';
const FONT_MED =
  Platform.OS === 'web'
    ? 'PlusJakartaSans-Medium, -apple-system, BlinkMacSystemFont, sans-serif'
    : 'PlusJakartaSans-Medium';
const FONT_MONO = Platform.OS === 'web' ? 'ui-monospace, Menlo, monospace' : 'monospace';

const BARCODE_WIDTHS = [
  6, 3, 10, 4, 2, 8, 3, 6, 12, 3, 5, 2, 9, 4, 6, 3, 11, 2, 5, 8, 3, 4, 10, 3, 6, 2, 8, 5, 4, 10, 3,
  6, 2, 9, 4, 7, 3, 11, 4, 5, 2, 8, 6, 3, 9, 4, 5, 10, 3, 6,
];

function heroFontSize(text: string, max: number): number {
  if (text.length <= 8) return max;
  if (text.length <= 11) return Math.round(max * 0.8);
  if (text.length <= 14) return Math.round(max * 0.66);
  return Math.round(max * 0.56);
}

function titleFontSize(text: string, max: number): number {
  if (text.length <= 13) return max;
  if (text.length <= 17) return Math.round(max * 0.84);
  return Math.round(max * 0.72);
}

/**
 * Pure vector 9:16 Instagram Story / MyDay recap card.
 *
 * Renders live at preview size on screen, and exports to a lossless 1080×1920
 * PNG via `svgRef.current.toDataURL(cb, { width: 1080, height: 1920 })` on
 * Android, iOS, and Web with zero external images (never taints canvas).
 */
const RecapStoryCard = forwardRef<Svg, RecapStoryCardProps>(function RecapStoryCard(
  { model, theme, showAmounts, showCrew, avatarDataUris, width, height },
  ref,
) {
  const renderLogo = (x: number, y: number, size: number, bg: string, fg: string) => (
    <G>
      <Rect x={x} y={y} width={size} height={size} rx={size * 0.28} fill={bg} />
      <SvgText
        x={x + size / 2}
        y={y + size * 0.7}
        fill={fg}
        fontSize={Math.round(size * 0.58)}
        fontFamily={FONT_EXTRA}
        textAnchor="middle"
      >
        T
      </SvgText>
    </G>
  );

  const renderCrewAvatars = (
    startX: number,
    centerY: number,
    radius: number,
    overlap: number,
    ringColor: string,
    clipPrefix: string,
  ) => {
    const step = radius * 2 - overlap;
    const count = model.crew.length;
    const totalWidth =
      count === 0
        ? 0
        : radius * 2 + (count - 1) * step + (model.extraCrew > 0 ? step : 0);

    const defs = model.crew.map((member, idx) => {
      if (!avatarDataUris?.[member.id]) return null;
      const cx = startX + radius + idx * step;
      return (
        <ClipPath key={member.id} id={`${clipPrefix}-av-${idx}`}>
          <Circle cx={cx} cy={centerY} r={radius} />
        </ClipPath>
      );
    });

    return {
      totalWidth,
      defs,
      node: (
        <G>
          {model.crew.map((member, idx) => {
            const cx = startX + radius + idx * step;
            const photoUri = avatarDataUris?.[member.id];
            return (
              <G key={member.id}>
                <Circle cx={cx} cy={centerY} r={radius + 4} fill={ringColor} />
                <Circle cx={cx} cy={centerY} r={radius} fill={member.bg} />
                <SvgText
                  x={cx}
                  y={centerY + Math.round(radius * 0.34)}
                  fill={member.fg}
                  fontSize={Math.round(radius * 0.92)}
                  fontFamily={FONT_EXTRA}
                  textAnchor="middle"
                >
                  {member.initial}
                </SvgText>
                {!!photoUri && (
                  <SvgImage
                    x={cx - radius}
                    y={centerY - radius}
                    width={radius * 2}
                    height={radius * 2}
                    href={photoUri}
                    preserveAspectRatio="xMidYMid slice"
                    clipPath={`url(#${clipPrefix}-av-${idx})`}
                  />
                )}
              </G>
            );
          })}
          {model.extraCrew > 0 && (
            <G>
              <Circle cx={startX + radius + count * step} cy={centerY} r={radius + 4} fill={ringColor} />
              <Circle cx={startX + radius + count * step} cy={centerY} r={radius} fill="#2A2A32" />
              <SvgText
                x={startX + radius + count * step}
                y={centerY + Math.round(radius * 0.32)}
                fill="#FFFFFF"
                fontSize={Math.round(radius * 0.78)}
                fontFamily={FONT_BOLD}
                textAnchor="middle"
              >
                +{model.extraCrew}
              </SvgText>
            </G>
          )}
        </G>
      ),
    };
  };

  const renderSegmentedBar = (
    x: number,
    y: number,
    barW: number,
    barH: number,
    trackBg: string,
    clipId: string,
  ) => {
    const gap = 6;
    const n = model.categories.length;
    const usableW = Math.max(1, barW - gap * Math.max(0, n - 1));
    let cursor = x;
    const segments = model.categories.map((cat, idx) => {
      const segW = idx === n - 1 ? Math.max(0, x + barW - cursor) : Math.round((cat.pct / 100) * usableW);
      const out = { key: cat.key, x: cursor, w: segW, color: cat.color };
      cursor += segW + gap;
      return out;
    });

    return (
      <G>
        <Rect x={x} y={y} width={barW} height={barH} rx={barH / 2} fill={trackBg} />
        <G clipPath={`url(#${clipId})`}>
          {segments.map((seg) => (
            <Rect key={seg.key} x={seg.x} y={y} width={seg.w} height={barH} fill={seg.color} />
          ))}
        </G>
      </G>
    );
  };

  if (theme === 'boarding') {
    const pad = 64;
    const cardX = pad;
    const cardY = 160;
    const cardW = STORY_WIDTH - pad * 2;
    const cardH = 1580;
    const perfY = cardY + 558;
    const statY = perfY + 72;
    const barY = statY + 180;
    const hlY = barY + 244;
    const codeY = cardY + cardH - 168;
    const avatars = renderCrewAvatars(cardX + 48, cardY + 482, 27, 12, '#F6F1E5', 'bp');

    // Precompute barcode bars cleanly.
    const barcodeRects: { x: number; w: number }[] = [];
    let bx = cardX + 74;
    const maxBx = cardX + cardW - 74;
    for (let i = 0; bx < maxBx; i++) {
      const bw = BARCODE_WIDTHS[i % BARCODE_WIDTHS.length];
      if (i % 2 === 0 && bx + bw <= maxBx) barcodeRects.push({ x: bx, w: bw });
      bx += bw + 4;
    }

    const ticketRows: [string, string][] = model.highlights.map((h) => [
      h.kicker,
      `${h.title}${h.sub ? ' · ' + h.sub : ''}`,
    ]);

    return (
      <Svg ref={ref} viewBox="0 0 1080 1920" width={width} height={height}>
        <Defs>
          <LinearGradient id="bpBg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#1D1B18" />
            <Stop offset="1" stopColor="#121110" />
          </LinearGradient>
          <ClipPath id="bpCardClip">
            <Rect x={cardX} y={cardY} width={cardW} height={cardH} rx={44} />
          </ClipPath>
          <ClipPath id="bpBarClip">
            <Rect x={cardX + 48} y={barY + 24} width={cardW - 96} height={26} rx={13} />
          </ClipPath>
          {showCrew && avatars.defs}
        </Defs>

        <Rect x={0} y={0} width={STORY_WIDTH} height={STORY_HEIGHT} fill="url(#bpBg)" />
        <Rect x={cardX} y={cardY} width={cardW} height={cardH} rx={44} fill="#F6F1E5" />

        {/* Yellow boarding pass header strip */}
        <G clipPath="url(#bpCardClip)">
          <Rect x={cardX} y={cardY} width={cardW} height={210} fill="#FEBB1B" />
        </G>

        {renderLogo(cardX + 46, cardY + 54, 62, '#161616', '#FEBB1B')}
        <SvgText x={cardX + 124} y={cardY + 86} fill="#161616" fontSize={32} fontFamily={FONT_EXTRA}>
          TRIPSPLIT
        </SvgText>
        <SvgText x={cardX + 124} y={cardY + 118} fill="#161616" fontSize={20} fontFamily={FONT_MONO}>
          BOARDING PASS · TRIP RECAP
        </SvgText>

        <SvgText
          x={cardX + cardW - 46}
          y={cardY + 94}
          fill="#161616"
          fontSize={34}
          fontFamily={FONT_MONO}
          fontWeight="bold"
          textAnchor="end"
        >
          {`${model.days ? `${model.days}D / ` : ''}${model.memberCount}PAX`}
        </SvgText>
        <SvgText
          x={cardX + cardW - 46}
          y={cardY + 126}
          fill="#161616"
          fontSize={19}
          fontFamily={FONT_MONO}
          textAnchor="end"
        >
          {model.balanced ? 'STATUS: SETTLED ✓' : 'STATUS: SETTLING'}
        </SvgText>

        {/* Destination title */}
        <SvgText x={cardX + 48} y={cardY + 280} fill="#7A7264" fontSize={22} fontFamily={FONT_MONO}>
          DESTINATION / TRIP
        </SvgText>
        <SvgText
          x={cardX + 46}
          y={cardY + 362}
          fill="#161616"
          fontSize={titleFontSize(model.tripTitleUpper, 68)}
          fontFamily={FONT_EXTRA}
        >
          {model.tripTitleUpper}
        </SvgText>
        <SvgText x={cardX + 48} y={cardY + 414} fill="#554F44" fontSize={25} fontFamily={FONT_MONO}>
          {model.dateRange}
        </SvgText>

        {/* Crew row */}
        {showCrew && model.crew.length > 0 && (
          <G>
            {avatars.node}
            <SvgText
              x={cardX + 66 + avatars.totalWidth}
              y={cardY + 490}
              fill="#554F44"
              fontSize={23}
              fontFamily={FONT_BOLD}
            >
              {model.crew.map((c) => c.firstName).join(' · ')}
            </SvgText>
          </G>
        )}

        {/* Passport stamp */}
        <G transform={`translate(${cardX + cardW - 134}, ${cardY + 340}) rotate(-8)`}>
          <Circle
            cx={0}
            cy={0}
            r={74}
            fill="none"
            stroke={model.balanced ? 'rgba(30, 135, 75, 0.55)' : 'rgba(217, 119, 6, 0.55)'}
            strokeWidth={4}
          />
          <Circle
            cx={0}
            cy={0}
            r={62}
            fill="none"
            stroke={model.balanced ? 'rgba(30, 135, 75, 0.45)' : 'rgba(217, 119, 6, 0.45)'}
            strokeWidth={2}
            strokeDasharray="6 5"
          />
          <SvgText
            x={0}
            y={-4}
            fill={model.balanced ? '#1E874B' : '#B45309'}
            fontSize={21}
            fontFamily={FONT_MONO}
            fontWeight="bold"
            textAnchor="middle"
          >
            {model.balanced ? 'SQUARED' : 'TRIP'}
          </SvgText>
          <SvgText
            x={0}
            y={22}
            fill={model.balanced ? '#1E874B' : '#B45309'}
            fontSize={21}
            fontFamily={FONT_MONO}
            fontWeight="bold"
            textAnchor="middle"
          >
            {model.balanced ? 'UP ✓' : 'LOGGED'}
          </SvgText>
        </G>

        {/* Perforated tear divider + cutouts */}
        <Line
          x1={cardX + 36}
          y1={perfY}
          x2={cardX + cardW - 36}
          y2={perfY}
          stroke="#CFC7B6"
          strokeWidth={3}
          strokeDasharray="12 12"
        />
        <Circle cx={cardX} cy={perfY} r={26} fill="#181614" />
        <Circle cx={cardX + cardW} cy={perfY} r={26} fill="#181614" />

        {/* Big Spend / Duration row */}
        <SvgText x={cardX + 48} y={statY} fill="#7A7264" fontSize={22} fontFamily={FONT_MONO}>
          {showAmounts ? 'TOTAL SPEND' : 'TRIP DURATION'}
        </SvgText>
        <SvgText
          x={cardX + 46}
          y={statY + 102}
          fill="#161616"
          fontSize={heroFontSize(model.heroValue, 94)}
          fontFamily={FONT_EXTRA}
        >
          {model.heroValue}
        </SvgText>

        {/* Right mini stats */}
        <SvgText x={cardX + cardW - 310} y={statY} fill="#7A7264" fontSize={20} fontFamily={FONT_MONO}>
          {showAmounts ? 'PER PERSON' : 'EXPENSES'}
        </SvgText>
        <SvgText
          x={cardX + cardW - 310}
          y={statY + 44}
          fill="#161616"
          fontSize={34}
          fontFamily={FONT_EXTRA}
        >
          {showAmounts ? model.perPersonText : String(model.expenseCount)}
        </SvgText>

        <SvgText
          x={cardX + cardW - 310}
          y={statY + 90}
          fill="#7A7264"
          fontSize={20}
          fontFamily={FONT_MONO}
        >
          {showAmounts ? 'EXPENSES · PLANS' : 'PLANS MADE'}
        </SvgText>
        <SvgText
          x={cardX + cardW - 310}
          y={statY + 128}
          fill="#161616"
          fontSize={30}
          fontFamily={FONT_EXTRA}
        >
          {showAmounts ? `${model.expenseCount} · ${model.planCount}` : String(model.planCount)}
        </SvgText>

        {/* Category breakdown */}
        <SvgText x={cardX + 48} y={barY} fill="#7A7264" fontSize={22} fontFamily={FONT_MONO}>
          SPEND BREAKDOWN
        </SvgText>
        {model.categories.length > 0 ? (
          <G>
            {renderSegmentedBar(cardX + 48, barY + 24, cardW - 96, 26, '#E6DFCE', 'bpBarClip')}
            {model.categories.map((cat, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const cx = cardX + 48 + col * ((cardW - 96) / 2 + 12);
              const cy = barY + 98 + row * 66;
              return (
                <G key={cat.key}>
                  <Circle cx={cx + 9} cy={cy - 8} r={9} fill={cat.color} />
                  <SvgText x={cx + 28} y={cy} fill="#161616" fontSize={24} fontFamily={FONT_BOLD}>
                    {`${cat.label}  ${cat.pct}%`}
                  </SvgText>
                  {showAmounts && (
                    <SvgText x={cx + 28} y={cy + 28} fill="#6D6659" fontSize={21} fontFamily={FONT_MONO}>
                      {cat.amountText}
                    </SvgText>
                  )}
                </G>
              );
            })}
          </G>
        ) : (
          <SvgText x={cardX + 48} y={barY + 66} fill="#6D6659" fontSize={24} fontFamily={FONT_MED}>
            No categorized expenses logged yet.
          </SvgText>
        )}

        {/* Highlights Box */}
        <Rect x={cardX + 44} y={hlY} width={cardW - 88} height={296} rx={26} fill="#ECE5D5" />
        {ticketRows.map(([label, val], idx) => {
          const ry = hlY + 56 + idx * 66;
          return (
            <G key={label}>
              {idx > 0 && (
                <Rect x={cardX + 74} y={ry - 38} width={cardW - 148} height={1.5} fill="#DDD5C2" />
              )}
              <SvgText x={cardX + 74} y={ry} fill="#7A7264" fontSize={19} fontFamily={FONT_MONO}>
                {label}
              </SvgText>
              <SvgText
                x={cardX + cardW - 74}
                y={ry}
                fill="#161616"
                fontSize={23}
                fontFamily={FONT_BOLD}
                textAnchor="end"
              >
                {val}
              </SvgText>
            </G>
          );
        })}

        {/* Barcode footer */}
        <G>
          {barcodeRects.map((bar, idx) => (
            <Rect key={idx} x={bar.x} y={codeY} width={bar.w} height={74} fill="#1A1A1A" />
          ))}
        </G>
        <SvgText
          x={STORY_WIDTH / 2}
          y={codeY + 112}
          fill="#6D6659"
          fontSize={20}
          fontFamily={FONT_MONO}
          textAnchor="middle"
        >
          TRIPSPLIT  ·  NO DRAMA, JUST TRIPS
        </SvgText>
      </Svg>
    );
  }

  if (theme === 'sunset') {
    const pad = 74;
    const contentW = STORY_WIDTH - pad * 2;
    const heroY = 550;
    const heroH = 310;
    const catY = 900;
    const catH = 330;
    const awY = 1270;
    const gap = 22;
    const boxW = (contentW - gap) / 2;
    const boxH = 196;
    const avatars = renderCrewAvatars(pad, 474, 28, 12, '#FE9D30', 'sun');

    return (
      <Svg ref={ref} viewBox="0 0 1080 1920" width={width} height={height}>
        <Defs>
          <LinearGradient id="sunBg" x1="0" y1="0" x2="0.8" y2="1">
            <Stop offset="0" stopColor="#FEBB1B" />
            <Stop offset="0.36" stopColor="#FF7A45" />
            <Stop offset="0.72" stopColor="#4A246D" />
            <Stop offset="1" stopColor="#18102C" />
          </LinearGradient>
          <ClipPath id="sunBarClip">
            <Rect x={pad + 40} y={catY + 92} width={contentW - 80} height={28} rx={14} />
          </ClipPath>
          {showCrew && avatars.defs}
        </Defs>

        <Rect x={0} y={0} width={STORY_WIDTH} height={STORY_HEIGHT} fill="url(#sunBg)" />

        {/* Decorative geometric rings */}
        <Circle cx={920} cy={320} r={290} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={3} />
        <Circle cx={920} cy={320} r={210} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={3} />
        <Circle cx={140} cy={1520} r={260} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={3} />

        {/* Header */}
        {renderLogo(pad, 168, 56, '#141414', '#FEBB1B')}
        <SvgText x={pad + 72} y={200} fill="#141414" fontSize={32} fontFamily={FONT_EXTRA}>
          TripSplit
        </SvgText>
        <SvgText x={pad + 72} y={224} fill="#141414" fontSize={20} fontFamily={FONT_BOLD}>
          WRAPPED RECAP
        </SvgText>

        {/* Tilted sticker pill */}
        <G transform={`translate(${STORY_WIDTH - pad - 150}, 202) rotate(3)`}>
          <Rect x={-146} y={-28} width={292} height={56} rx={28} fill="#141414" />
          <SvgText
            x={0}
            y={8}
            fill="#FEBB1B"
            fontSize={22}
            fontFamily={FONT_EXTRA}
            textAnchor="middle"
          >
            {model.statusLabel}
          </SvgText>
        </G>

        {/* Trip title */}
        <SvgText x={pad} y={314} fill="rgba(20,20,20,0.72)" fontSize={23} fontFamily={FONT_BOLD}>
          {`${model.dateRange}${model.days ? `  ·  ${model.days}D` : ''}`}
        </SvgText>
        <SvgText
          x={pad}
          y={404}
          fill="#141414"
          fontSize={titleFontSize(model.tripTitle, 78)}
          fontFamily={FONT_EXTRA}
        >
          {model.tripTitle}
        </SvgText>

        {showCrew && model.crew.length > 0 ? (
          <G>
            {avatars.node}
            <SvgText
              x={pad + 20 + avatars.totalWidth}
              y={483}
              fill="#141414"
              fontSize={25}
              fontFamily={FONT_BOLD}
            >
              {`The Squad (${model.memberCount})`}
            </SvgText>
          </G>
        ) : (
          <SvgText x={pad} y={474} fill="#141414" fontSize={25} fontFamily={FONT_BOLD}>
            {model.crewSummary}
          </SvgText>
        )}

        {/* Hero floating dark card */}
        <Rect
          x={pad}
          y={heroY}
          width={contentW}
          height={heroH}
          rx={40}
          fill="rgba(18, 12, 34, 0.88)"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={2.5}
        />
        <SvgText x={pad + 44} y={heroY + 66} fill="#FEBB1B" fontSize={23} fontFamily={FONT_BOLD}>
          {showAmounts ? 'WE SPENT A TOTAL OF' : 'THE TRIP IN NUMBERS'}
        </SvgText>
        <SvgText
          x={pad + 42}
          y={heroY + 190}
          fill="#FFFFFF"
          fontSize={heroFontSize(model.heroValue, 108)}
          fontFamily={FONT_EXTRA}
        >
          {model.heroValue}
        </SvgText>
        <SvgText x={pad + 44} y={heroY + 258} fill="#E6DEFA" fontSize={25} fontFamily={FONT_SEMI}>
          {model.heroMeta}
        </SvgText>

        {/* Categories frosted card */}
        <Rect
          x={pad}
          y={catY}
          width={contentW}
          height={catH}
          rx={36}
          fill="rgba(255,255,255,0.14)"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth={2}
        />
        <SvgText x={pad + 40} y={catY + 62} fill="#FFFFFF" fontSize={29} fontFamily={FONT_EXTRA}>
          Where the budget went
        </SvgText>

        {model.categories.length > 0 ? (
          <G>
            {renderSegmentedBar(
              pad + 40,
              catY + 92,
              contentW - 80,
              28,
              'rgba(0,0,0,0.28)',
              'sunBarClip',
            )}
            {model.categories.map((cat, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const cx = pad + 40 + col * ((contentW - 80) / 2 + 12);
              const cy = catY + 178 + row * 74;
              return (
                <G key={cat.key}>
                  <Circle cx={cx + 10} cy={cy - 8} r={10} fill={cat.color} />
                  <SvgText x={cx + 32} y={cy} fill="#FFFFFF" fontSize={25} fontFamily={FONT_BOLD}>
                    {cat.label}
                  </SvgText>
                  <SvgText
                    x={cx + 32}
                    y={cy + 32}
                    fill="rgba(255,255,255,0.85)"
                    fontSize={22}
                    fontFamily={FONT_MED}
                  >
                    {showAmounts ? `${cat.pct}% · ${cat.amountText}` : `${cat.pct}% share`}
                  </SvgText>
                </G>
              );
            })}
          </G>
        ) : (
          <SvgText
            x={pad + 40}
            y={catY + 160}
            fill="rgba(255,255,255,0.85)"
            fontSize={24}
            fontFamily={FONT_MED}
          >
            Add expenses to see your category breakdown.
          </SvgText>
        )}

        {/* 2x2 Highlights Bento */}
        {model.highlights.map((card, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          const x = pad + col * (boxW + gap);
          const y = awY + row * (boxH + gap);
          return (
            <G key={card.kicker}>
              <Rect
                x={x}
                y={y}
                width={boxW}
                height={boxH}
                rx={30}
                fill="rgba(18, 12, 34, 0.72)"
                stroke="rgba(255,255,255,0.18)"
                strokeWidth={2}
              />
              <SvgText x={x + 30} y={y + 54} fill="#FEBB1B" fontSize={20} fontFamily={FONT_BOLD}>
                {`${card.emoji}  ${card.kicker}`}
              </SvgText>
              <SvgText x={x + 30} y={y + 112} fill="#FFFFFF" fontSize={33} fontFamily={FONT_EXTRA}>
                {card.title}
              </SvgText>
              <SvgText x={x + 30} y={y + 154} fill="#D2C8E8" fontSize={22} fontFamily={FONT_MED}>
                {card.sub}
              </SvgText>
            </G>
          );
        })}

        <SvgText
          x={STORY_WIDTH / 2}
          y={1756}
          fill="rgba(255,255,255,0.75)"
          fontSize={24}
          fontFamily={FONT_SEMI}
          textAnchor="middle"
        >
          Made with TripSplit  ·  tripsplit-14f93.web.app
        </SvgText>
      </Svg>
    );
  }

  // Default: Midnight Gold
  const pad = 76;
  const contentW = STORY_WIDTH - pad * 2;
  const heroY = 540;
  const heroH = 310;
  const catY = 890;
  const catH = 330;
  const gridY = 1260;
  const gap = 24;
  const boxW = (contentW - gap) / 2;
  const boxH = 200;
  const avatars = renderCrewAvatars(pad, 466, 28, 14, '#14120D', 'mg');

  return (
    <Svg ref={ref} viewBox="0 0 1080 1920" width={width} height={height}>
      <Defs>
        <LinearGradient id="mgBg" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#0C0C0F" />
          <Stop offset="0.45" stopColor="#14120D" />
          <Stop offset="1" stopColor="#0A0A0D" />
        </LinearGradient>
        <RadialGradient id="mgGlowTop" cx="50%" cy="29%" rx="50%" ry="28%">
          <Stop offset="0" stopColor="#FEBB1B" stopOpacity="0.24" />
          <Stop offset="0.55" stopColor="#FEBB1B" stopOpacity="0.06" />
          <Stop offset="1" stopColor="#FEBB1B" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="mgGlowBot" cx="80%" cy="82%" rx="38%" ry="22%">
          <Stop offset="0" stopColor="#4CC27F" stopOpacity="0.14" />
          <Stop offset="1" stopColor="#4CC27F" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="mgHeroGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FEBB1B" stopOpacity="0.16" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0.04" />
        </LinearGradient>
        <ClipPath id="mgBarClip">
          <Rect x={pad + 40} y={catY + 90} width={contentW - 80} height={26} rx={13} />
        </ClipPath>
        {showCrew && avatars.defs}
      </Defs>

      <Rect x={0} y={0} width={STORY_WIDTH} height={STORY_HEIGHT} fill="url(#mgBg)" />
      <Rect x={0} y={0} width={STORY_WIDTH} height={STORY_HEIGHT} fill="url(#mgGlowTop)" />
      <Rect x={0} y={0} width={STORY_WIDTH} height={STORY_HEIGHT} fill="url(#mgGlowBot)" />

      {/* Subtle architectural corner rings */}
      <Circle cx={960} cy={220} r={240} fill="none" stroke="rgba(254,187,27,0.08)" strokeWidth={2} />
      <Circle cx={120} cy={1660} r={220} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth={2} />

      {/* Top safe-area brand bar */}
      {renderLogo(pad, 168, 56, '#FEBB1B', '#141414')}
      <SvgText x={pad + 72} y={200} fill="#FFFFFF" fontSize={30} fontFamily={FONT_EXTRA}>
        TripSplit
      </SvgText>
      <SvgText x={pad + 72} y={224} fill="#A0A0A8" fontSize={20} fontFamily={FONT_BOLD}>
        TRIP RECAP
      </SvgText>

      {/* Status pill */}
      <Rect
        x={STORY_WIDTH - pad - 284}
        y={174}
        width={284}
        height={52}
        rx={26}
        fill={model.balanced ? 'rgba(76, 194, 127, 0.16)' : 'rgba(245, 167, 94, 0.16)'}
        stroke={model.balanced ? 'rgba(76, 194, 127, 0.45)' : 'rgba(245, 167, 94, 0.45)'}
        strokeWidth={2}
      />
      <SvgText
        x={STORY_WIDTH - pad - 142}
        y={208}
        fill={model.balanced ? '#4CC27F' : '#F5A75E'}
        fontSize={22}
        fontFamily={FONT_BOLD}
        textAnchor="middle"
      >
        {model.statusLabel}
      </SvgText>

      {/* Dates & Title */}
      <SvgText x={pad} y={312} fill="#FEBB1B" fontSize={23} fontFamily={FONT_BOLD}>
        {model.dateRange}
      </SvgText>
      <SvgText
        x={pad}
        y={398}
        fill="#FFFFFF"
        fontSize={titleFontSize(model.tripTitle, 74)}
        fontFamily={FONT_EXTRA}
      >
        {model.tripTitle}
      </SvgText>

      {/* Crew stack */}
      {showCrew && model.crew.length > 0 ? (
        <G>
          {avatars.node}
          <SvgText
            x={pad + 22 + avatars.totalWidth}
            y={474}
            fill="#C8C8D0"
            fontSize={25}
            fontFamily={FONT_SEMI}
          >
            {model.crewSummary}
          </SvgText>
        </G>
      ) : (
        <SvgText x={pad} y={468} fill="#C8C8D0" fontSize={26} fontFamily={FONT_SEMI}>
          {model.crewSummary}
        </SvgText>
      )}

      {/* Hero Flex Card */}
      <Rect
        x={pad}
        y={heroY}
        width={contentW}
        height={heroH}
        rx={38}
        fill="url(#mgHeroGrad)"
        stroke="rgba(254, 187, 27, 0.42)"
        strokeWidth={2.5}
      />
      <SvgText x={pad + 44} y={heroY + 66} fill="#FEBB1B" fontSize={23} fontFamily={FONT_BOLD}>
        {model.heroKicker}
      </SvgText>
      <SvgText
        x={pad + 42}
        y={heroY + 190}
        fill="#FFFFFF"
        fontSize={heroFontSize(model.heroValue, 108)}
        fontFamily={FONT_EXTRA}
      >
        {model.heroValue}
      </SvgText>
      <SvgText x={pad + 44} y={heroY + 258} fill="#D4D4DC" fontSize={25} fontFamily={FONT_SEMI}>
        {model.heroMeta}
      </SvgText>

      {/* Where It Went Card */}
      <Rect
        x={pad}
        y={catY}
        width={contentW}
        height={catH}
        rx={34}
        fill="rgba(255,255,255,0.045)"
        stroke="rgba(255,255,255,0.11)"
        strokeWidth={2}
      />
      <SvgText x={pad + 40} y={catY + 60} fill="#FFFFFF" fontSize={28} fontFamily={FONT_BOLD}>
        Where it went
      </SvgText>
      <SvgText
        x={pad + contentW - 40}
        y={catY + 58}
        fill="#9A9AA4"
        fontSize={22}
        fontFamily={FONT_MED}
        textAnchor="end"
      >
        {model.categories.length > 0 ? `Top ${model.categories.length} categories` : ''}
      </SvgText>

      {model.categories.length > 0 ? (
        <G>
          {renderSegmentedBar(
            pad + 40,
            catY + 90,
            contentW - 80,
            26,
            'rgba(255,255,255,0.08)',
            'mgBarClip',
          )}
          {model.categories.map((cat, idx) => {
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            const cx = pad + 40 + col * ((contentW - 80) / 2 + 12);
            const cy = catY + 174 + row * 74;
            return (
              <G key={cat.key}>
                <Circle cx={cx + 10} cy={cy - 8} r={10} fill={cat.color} />
                <SvgText x={cx + 32} y={cy} fill="#FFFFFF" fontSize={25} fontFamily={FONT_BOLD}>
                  {cat.label}
                </SvgText>
                <SvgText x={cx + 32} y={cy + 32} fill="#A0A0AA" fontSize={22} fontFamily={FONT_MED}>
                  {showAmounts ? `${cat.pct}% · ${cat.amountText}` : `${cat.pct}% of trip`}
                </SvgText>
              </G>
            );
          })}
        </G>
      ) : (
        <SvgText x={pad + 40} y={catY + 165} fill="#A0A0AA" fontSize={24} fontFamily={FONT_MED}>
          Add expenses to see your category breakdown.
        </SvgText>
      )}

      {/* 2x2 Highlights Bento */}
      {model.highlights.map((card, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = pad + col * (boxW + gap);
        const y = gridY + row * (boxH + gap);
        return (
          <G key={card.kicker}>
            <Rect
              x={x}
              y={y}
              width={boxW}
              height={boxH}
              rx={30}
              fill="rgba(255,255,255,0.045)"
              stroke="rgba(255,255,255,0.1)"
              strokeWidth={2}
            />
            <Rect x={x + 32} y={y + 32} width={36} height={6} rx={3} fill={card.accent} />
            <SvgText x={x + 32} y={y + 74} fill={card.accent} fontSize={20} fontFamily={FONT_BOLD}>
              {card.kicker}
            </SvgText>
            <SvgText x={x + 32} y={y + 126} fill="#FFFFFF" fontSize={34} fontFamily={FONT_EXTRA}>
              {card.title}
            </SvgText>
            <SvgText x={x + 32} y={y + 166} fill="#A4A4AE" fontSize={23} fontFamily={FONT_MED}>
              {card.sub}
            </SvgText>
          </G>
        );
      })}

      {/* Watermark footer */}
      <SvgText
        x={STORY_WIDTH / 2}
        y={1756}
        fill="rgba(255,255,255,0.45)"
        fontSize={24}
        fontFamily={FONT_SEMI}
        textAnchor="middle"
      >
        Split effortlessly with TripSplit  ·  tripsplit-14f93.web.app
      </SvgText>
    </Svg>
  );
});

export default RecapStoryCard;
