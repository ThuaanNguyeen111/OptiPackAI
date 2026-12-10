import { memo, type ReactNode } from 'react'
import { STAGE_COLOR, type FulfillmentStage } from '../../lib/stage-colors'
import { project } from '../landing/editorial/iso'
import { PackedCarton } from '../landing/editorial/PackedCartonIllustration'
import { BikeFront, BikeRear } from '../landing/editorial/story/Motorbike'
import { Rack, SealedCarton } from '../landing/editorial/story/StoryScene'
import { ON_BIKE } from '../landing/editorial/story/world'

/* Bốn cảnh của trang giới thiệu, thu nhỏ cho bốn bước ở Tổng quan. Tên bước đứng cạnh nên ẩn với trình đọc màn hình. */

const onBike = project(ON_BIKE)

const SCENES: Record<FulfillmentStage, { viewBox: string; art: ReactNode }> = {
  pick: { viewBox: '-1300 -1300 790 830', art: <Rack /> },
  pack: { viewBox: '-260 -262 590 560', art: <PackedCarton /> },
  ship: {
    viewBox: '316 -36 732 760',
    art: (
      <>
        <BikeRear />
        <g transform={`translate(${onBike.x} ${onBike.y})`}>
          <SealedCarton />
        </g>
        <BikeFront />
      </>
    ),
  },
  return: {
    viewBox: '-260 -262 590 560',
    art: (
      <>
        <SealedCarton />
        {/* mũi tên quay về */}
        <g fill="none" stroke={STAGE_COLOR.return} strokeWidth={17} strokeLinecap="round" strokeLinejoin="round">
          <path d="M262 18 C268 -150 60 -232 -112 -172" />
          <path d="M-64 -226 L-120 -170 L-56 -124" />
        </g>
      </>
    ),
  },
}

export const StageArt = memo(function StageArt({ stage }: { stage: FulfillmentStage }): ReactNode {
  const { viewBox, art } = SCENES[stage]
  return (
    <svg viewBox={viewBox} className="dash-stage-art" aria-hidden>
      {art}
    </svg>
  )
})
