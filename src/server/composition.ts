import fs from 'node:fs';
import path from 'node:path';
import type { CustomCompositionPlaybook } from './state.js';

export interface CompositionPlaybook {
  id: string;
  title: string;
  tags: string[];
  ratios: string[];
  shotType: string;
  cameraHint: string;
  placement: string;
  pitfall: string;
  promptGuide: string;
  isCustom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CuratedComposition {
  id: string;
  code: string;
  group: 'space' | 'geometry' | 'depth' | 'editorial' | 'eastern';
  groupLabel: string;
  name: string;
  en: string;
  summary: string;
  svgKey: string;
  atlasRelPath: string;
  playbooks: CompositionPlaybook[];
}

export interface AtlasCategory {
  id: string;
  label: string;
  count: number;
}

export interface AtlasItem {
  relPath: string;
  categoryId: string;
  name: string;
  code: string;
}

export interface AtlasScanResult {
  categories: AtlasCategory[];
  items: AtlasItem[];
  total: number;
}

const ATLAS_DIR_LABELS: Record<string, string> = {
  '01-composition-logic': '基础构图逻辑',
  '02-visual-principles': '视觉原则',
  '03-editorial-advertising': '杂志与广告版式',
  '04-type-grid-cjk': '字体与网格',
  '05-web-ui': '界面布局',
  '06-film-frame': '电影画幅调度',
  '07-chinese-composition': '中国画构图',
  '08-presentation': '演示版式',
};

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export const CURATED_COMPOSITIONS: CuratedComposition[] = [
  // === 空间分割 (space) ===
  {
    id: 'rule-of-thirds',
    code: 'C01',
    group: 'space',
    groupLabel: '空间分割',
    name: '三分法构图',
    en: 'RULE OF THIRDS',
    summary: '用横竖三分线把主体与视线落到交叉点，避免平庸居中站姿。',
    svgKey: 'thirds',
    atlasRelPath: '01-composition-logic/001-三分法构图.png',
    playbooks: [
      {
        id: 'thirds-gaze',
        title: '视线留白三分',
        tags: ['电影叙事', '安静留白'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 七分身',
        cameraHint: '略低于眼平线，50mm 等效视角',
        placement: '人物压在左或右三分线上，脸与视线明确朝向占 2/3 的宽留白侧。',
        pitfall: '切忌朝窄边看，视线撞到画框边缘会让人觉得局促憋闷。',
        promptGuide: '将人物置于画面右侧三分线上，头部略低于上三分线，身体与目光朝向左方大片柔和留白的远景延伸，左 2/3 保留环境空气感。',
      },
      {
        id: 'thirds-fg',
        title: '暗前景遮挡三分',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['16:9', '2:3'],
        shotType: '中近景 / 窥视镜头',
        cameraHint: '中长焦压缩景深，靠近门框/枝叶拍摄',
        placement: '画面一侧 1/3 用虚化的暗色前景（门框、柱子、窗帘、树叶）压住，主体落在另一侧受光交叉点。',
        pitfall: '前景不要抢锐度也不要完全遮住眼睛，保留暗部轮廓感即可。',
        promptGuide: '近景左侧三分之一被虚化的暗色门框与垂落枝叶遮挡，形成偷窥式景深压边；受光主体清晰落在右侧三分交叉点，视线穿透暗影。',
      },
      {
        id: 'thirds-horizon',
        title: '低地平线仰拍三分',
        tags: ['强视觉冲击', '电影叙事'],
        ratios: ['2:3', '16:9'],
        shotType: '全景 / 全身',
        cameraHint: '低机位略仰拍，拉长腿部与云空',
        placement: '地平线压在下三分线，天空、云层或高层建筑占据上 2/3，人物轮廓挺拔切过天空。',
        pitfall: '低机位必须交代双脚承重接触点，避免人物像贴在天空上的纸片。',
        promptGuide: '低机位微微仰拍，将地平线压在画面下三分线处，人物稳稳踩在地面并挺拔切入上三分之二的开阔云空，形成强烈纵深与呼吸感。',
      },
      {
        id: 'thirds-masthead',
        title: '杂志刊头留白三分',
        tags: ['杂志封面', '安静留白'],
        ratios: ['2:3', '3:4'],
        shotType: '七分身 / 半身',
        cameraHint: '平视微仰，背景明度克制干净',
        placement: '主体落在右下方或左下偏侧交叉点，上方与对侧留出干净负空间给大标题刊头。',
        pitfall: '留白区不要堆满杂乱高对比细节，否则文字压上去会脏。',
        promptGuide: '主体落在画面右下三分交叉点，左上三分之二保留低干扰的大面积净色/柔光背景用于承载刊头排版，人物肩线与发尾保持微斜动势。',
      },
      {
        id: 'thirds-dual',
        title: '双焦点对角三分',
        tags: ['双人张力', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 叙事景',
        cameraHint: '略微斜侧机位，前后景错落',
        placement: '主人物眼睛落在左上交点，关键道具/暖光源/第二人落在右下交点，两点连成一条隐性对角线。',
        pitfall: '两个焦点不要一样大、一样亮，必须主次分明（比如人锐利、道具略虚或小而亮）。',
        promptGuide: '双焦点对角呼应：主体脸部清晰落在左上三分交点，右下三分交点放置一盏暖光提灯或第二人物剪影，形成远近与明暗的叙事对话。',
      },
    ],
  },
  {
    id: 'golden-spiral',
    code: 'C02',
    group: 'space',
    groupLabel: '空间分割',
    name: '黄金螺旋构图',
    en: 'GOLDEN SPIRAL',
    summary: '借弧线与层次把视线从外缘层层旋入画面眼点。',
    svgKey: 'spiral',
    atlasRelPath: '01-composition-logic/003-黄金螺旋构图.png',
    playbooks: [
      {
        id: 'spiral-hair',
        title: '回眸发丝旋涡',
        tags: ['人像特写', '电影叙事'],
        ratios: ['2:3', '16:9'],
        shotType: '近景 / 胸像',
        cameraHint: '微俯拍或斜侧机位，利用弧形动势',
        placement: '长发、披肩或手臂沿外圈弧线包裹画框，最终把视觉焦点旋回双眼。',
        pitfall: '发丝不要散成一团乱麻，也不要拍成贴满屏幕的大头照；外圈曲线必须敞开出画并逐级收紧，严禁把丝巾/发丝写成首尾相连的闭合圆环框，否则会退化成环形框景。',
        promptGuide: '高俯拍中景偏侧，主体落右下眼点（头部约占画高 15%）；外圈先由敞开出画的弧形环境/阶梯搭出由宽到窄的收束骨架，扬起的长发与衣领只负责最后半圈向内回卷收进清晰受光的双眼里。',
      },
      {
        id: 'spiral-stair',
        title: '阶梯螺旋引导',
        tags: ['强视觉冲击', '电影叙事'],
        ratios: ['2:3', '1:1'],
        shotType: '大俯拍 / 仰拍',
        cameraHint: '高俯视或天井仰视，广角拉伸曲率',
        placement: '旋转楼梯、回廊或拱顶围绕主体盘旋，人物置于螺旋收束的黄金眼点。',
        pitfall: '外圈阶梯必须从画面边缘敞开进入、曲率半径由大变小（宽→窄、疏→密）逐级收紧，切忌画出对称圆环；同时严禁在陡峭大俯拍里写天花板灯具。',
        promptGuide: '陡峭高俯视开放式旋转楼梯，外圈宽大石阶从左下/左侧边沿敞开扫入，沿顶边与右侧逐级变窄、变密如鹦鹉螺般收束进右下最紧的螺旋眼点，人物立于内圈踏步回眸抬头望向镜头。',
      },
      {
        id: 'spiral-cocoon',
        title: '环境包裹收束',
        tags: ['安静留白', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 环境人像',
        cameraHint: '自然视线略偏高，中景带入周遭环境',
        placement: '枝条、床单褶皱、幕布或云层沿画面外围形成 C 形/螺旋半包围，烘托中心沉静的人物。',
        pitfall: '外围元素明度要压低或柔和，别抢过中心人物面部受光。',
        promptGuide: '周围垂落的布幔与柔和枝叶从画面边缘逐层向内弯折包裹，自然导引视线落向安静倚坐于内侧焦点的人物。',
      },
    ],
  },
  {
    id: 'center-symmetry',
    code: 'C03',
    group: 'space',
    groupLabel: '空间分割',
    name: '居中与对称构图',
    en: 'CENTER SYMMETRY',
    summary: '以强秩序中轴建立仪式感、压迫感或冷静的肖像张力。',
    svgKey: 'symmetry',
    atlasRelPath: '01-composition-logic/018-对称构图.png',
    playbooks: [
      {
        id: 'sym-arch',
        title: '庄重建筑中轴',
        tags: ['强视觉冲击', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '全景 / 全身',
        cameraHint: '严格水平正机位，低角度强化宏大',
        placement: '走廊、神殿、拱门左右镜像对称，人物立于绝对中轴灭点前方。',
        pitfall: '纯对称配僵硬站姿容易变设定图，建议加风吹衣摆、光影斜切或微微偏头破呆。',
        promptGuide: '严格水平正机位拍摄对称长廊，两侧立柱与拱窗向中央灭点整齐汇聚，人物立于中轴线上，但由单侧斜射暖光与飘动下摆打破死板感。',
      },
      {
        id: 'sym-broken',
        title: '微微破对称人像',
        tags: ['杂志封面', '人像特写'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 胸像',
        cameraHint: '平视正面直视镜头，背景克制',
        placement: '头肩基本居中保持稳重气场，用一侧抬手、斜向光束、歪斜领口或单侧耳饰制造“微失衡”。',
        pitfall: '不要左右完全复制黏贴，至少保留一处清晰的不对称叙事细节。',
        promptGuide: '人物居中直视镜头营造强肖像仪式感，背景简洁对称，通过单手轻触领口与斜切面颊的明暗交界制造微妙的不对称呼吸与时尚张力。',
      },
      {
        id: 'sym-mirror',
        title: '水面 / 镜面镜像',
        tags: ['安静留白', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '全景 / 远景',
        cameraHint: '贴近水面或反光地面的极低机位',
        placement: '画面横中线为镜面界线，上下映出倒影，让倒影带一点波纹或色温差。',
        pitfall: '倒影要略暗、略柔并带细微水波扭曲，别画成完全一模一样的上下翻转。',
        promptGuide: '贴近浅积水地面的低机位构图，中央水平线划分真实场景与略暗微晃的倒影，人物与天际光色在上下两半形成对称呼应。',
      },
    ],
  },
  {
    id: 'negative-space',
    code: 'C04',
    group: 'space',
    groupLabel: '空间分割',
    name: '负空间构图',
    en: 'NEGATIVE SPACE',
    summary: '用大面积克制的空白区把主体孤立出来，换来极高高级感与情绪呼吸。',
    svgKey: 'negspace',
    atlasRelPath: '01-composition-logic/013-负空间构图.png',
    playbooks: [
      {
        id: 'neg-sky',
        title: '大面积纯色 / 云空极简',
        tags: ['杂志封面', '安静留白'],
        ratios: ['2:3', '16:9'],
        shotType: '中景 / 远景',
        cameraHint: '仰拍或平拍干净天空/净墙',
        placement: '主体只占画面 15%–25%，其余大面积交给极低频的天空、薄云或纯色渐变背景。',
        pitfall: '空白区不是“死白/没画完”，必须保留轻微纹理、柔光衰减或色调变化。',
        promptGuide: '主体缩小至画面一侧约五分之一面积，其余大片空间留给带细腻纸感与柔和明暗渐变的开阔天空，营造极致呼吸感与海报级留白。',
      },
      {
        id: 'neg-lonely',
        title: '孤独小人物远景',
        tags: ['电影叙事', '安静留白'],
        ratios: ['21:9', '16:9'],
        shotType: '大远景',
        cameraHint: '宽银幕平远视角，凸显尺度对比',
        placement: '人物缩成远方一个小而高对比的剪影/亮色点，被广阔荒原、海面或雾山吞没。',
        pitfall: '不要给小人物写满脸部微表情细节，靠轮廓剪影与一点醒目服装色就够了。',
        promptGuide: '超宽幅大远景，广阔沉寂的海平面与低垂云幕占据绝大部分画面，小小的人物剪影孤立在下方偏侧，靠一抹亮色围巾或受光边锚定视线。',
      },
      {
        id: 'neg-wall',
        title: '光斑墙面留白',
        tags: ['杂志封面', '电影叙事'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 七分身',
        cameraHint: '斜侧面贴墙拍摄，柔和侧逆光',
        placement: '大片低对比素墙上投落斜向窗影或百叶光斑，主体倚墙偏居一角。',
        pitfall: '阴影边缘别乱碎，保持清晰大块的几何光形才能撑起高级感。',
        promptGuide: '大面积素色粉墙上斜斜投下清晰的窗格午后光斑，人物靠墙站在左下侧，墙面负空间被温柔光影切分出节奏与空气感。',
      },
    ],
  },

  // === 几何动线 (geometry) ===
  {
    id: 'diagonal',
    code: 'C05',
    group: 'geometry',
    groupLabel: '几何动线',
    name: '对角线构图',
    en: 'DIAGONAL',
    summary: '斜向主线打破水平垂直的安定，立刻注入力量、速度与戏剧张力。',
    svgKey: 'diagonal',
    atlasRelPath: '01-composition-logic/005-对角线法构图.png',
    playbooks: [
      {
        id: 'diag-dutch',
        title: '荷兰角倾斜张力',
        tags: ['强视觉冲击', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 全身',
        cameraHint: '相机滚转倾斜 12°–22°，勿过头',
        placement: '整条地平线与建筑立线明显倾斜，形成失衡、奔跑、坠落或街头酷感。',
        pitfall: '不要在毫无动势的呆立人像上硬歪镜头，会像手滑拍歪。',
        promptGuide: '镜头倾斜约 15 度形成荷兰角对角线，背景建筑与路面沿左下至右上斜切贯穿画面，人物迈步/回身朝斜上方发力打破静止。',
      },
      {
        id: 'diag-rail',
        title: '阶梯 / 栏杆斜切动势',
        tags: ['电影叙事', '杂志封面'],
        ratios: ['2:3', '16:9'],
        shotType: '全身 / 七分身',
        cameraHint: '顺楼梯侧上方或侧下方拍摄',
        placement: '借栏杆、屋檐、斑马线或扶梯构成强劲对角线，人物倚靠或沿线移动。',
        pitfall: '人物身体尽量与斜线形成“十字交错”或“同向延伸”，别贴成尴尬平行棒。',
        promptGuide: '一条笔直的金属栏杆/石阶从左下斜穿至右上切开画面，人物单手搭在栏杆上倚靠回头，身体倾角与栏杆形成利落的几何穿插。',
      },
      {
        id: 'diag-limb',
        title: '肢体延伸破框',
        tags: ['杂志封面', '强视觉冲击'],
        ratios: ['2:3', '3:4'],
        shotType: '全身 / 大动态',
        cameraHint: '广角近距离低机位强化透视夸张',
        placement: '伸出的手、踢出的腿、扬起的长大衣从一角斜拉至另一角，局部刻意出血破框。',
        pitfall: '必须明确区分左右手脚和各自承重接触点，防穿模断肢。',
        promptGuide: '低机位广角张力构图，人物从一侧跨步扑向镜头，长外套下摆与伸出的手臂沿着主对角线舒展延伸并微破画面边角，重心清晰落在支撑脚上。',
      },
      {
        id: 'diag-duel',
        title: '双人斜向对峙',
        tags: ['双人张力', '强视觉冲击'],
        ratios: ['16:9', '21:9'],
        shotType: '中全景 / 双人景',
        cameraHint: '前景一人近而大，后景一人远而小',
        placement: '两人呈近大远小的斜对角站位，眼神或武器指向彼此形成拉扯张力。',
        pitfall: '禁止把两人平排摆成证件照高度一致的左右站位。',
        promptGuide: '双人近大远小斜向对峙：近处角色背侧占左下角略虚化压暗，远处角色立于右上受光焦点直视前方，两人视线沿斜线激烈碰撞。',
      },
    ],
  },
  {
    id: 'triangle',
    code: 'C06',
    group: 'geometry',
    groupLabel: '几何动线',
    name: '三角形构图',
    en: 'TRIANGLE',
    summary: '正三角稳如磐石，倒三角蓄势待发，最适合坐姿、披风与多人站位。',
    svgKey: 'triangle',
    atlasRelPath: '01-composition-logic/041-三角构图.png',
    playbooks: [
      {
        id: 'tri-stable',
        title: '正三角坐姿稳重',
        tags: ['安静留白', '人像特写'],
        ratios: ['2:3', '4:5'],
        shotType: '全身 / 七分身',
        cameraHint: '平视略低，凸显裙摆或双腿展开底边',
        placement: '头部为顶点，双肩、手肘、展开的裙摆或盘起的双腿构成宽大稳固的底边。',
        pitfall: '别把膝盖拍成对称正切平齐，稍微高低错落更自然松弛。',
        promptGuide: '人物松弛坐于台阶或地毯上，头部居中偏上构成三角顶点，舒展的长裙褶皱与支撑地面的一手一脚自然撑开稳定底边，气场沉静笃定。',
      },
      {
        id: 'tri-inv',
        title: '倒三角动态不稳定',
        tags: ['强视觉冲击', '杂志封面'],
        ratios: ['2:3', '16:9'],
        shotType: '全身 / 半身',
        cameraHint: '高机位俯拍或动作腾空抓拍',
        placement: '上宽下窄：展开的披风/双臂/肩部在上方撑满，下方收束到交叉的双脚或一点着地。',
        pitfall: '人物需要明确的动作理由（垫脚、旋转、回头俯视），否则容易显得头重脚轻。',
        promptGuide: '微俯拍视角形成锐利倒三角构图，人物双臂与宽大肩线/披风在画面上方展开张力，视线向下俯瞰收束至下方交叉轻点的鞋尖，充满危殆与动感。',
      },
      {
        id: 'tri-group',
        title: '双人 / 三人三角站位',
        tags: ['双人张力', '电影叙事'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 群像',
        cameraHint: '平视错落调度，拉开前后距离',
        placement: '用高低、前后、坐立差异把 2–3 人头部连成不等边三角形，避免一字排开。',
        pitfall: '最主角色放在最高点或最亮处，别让所有人抢同一条水平线。',
        promptGuide: '多人不等边三角调度：主角坐或立于清晰受光的高点顶点，其余角色一近一远错落低位分布形成稳固又富层次的视线三角回路。',
      },
    ],
  },
  {
    id: 's-curve',
    code: 'C07',
    group: 'geometry',
    groupLabel: '几何动线',
    name: 'S形与曲线构图',
    en: 'S-CURVE',
    summary: '柔和蜿蜒的流动线条，兼顾优雅体态与纵深引导。',
    svgKey: 'scurve',
    atlasRelPath: '01-composition-logic/037-S 形构图.png',
    playbooks: [
      {
        id: 's-pose',
        title: '回身腰臀 S 动线',
        tags: ['杂志封面', '人像特写'],
        ratios: ['2:3', '3:4'],
        shotType: '七分身 / 全身',
        cameraHint: '略侧后方 3/4 角度，勾勒轮廓光',
        placement: '重心落在单腿，髋部与肩部反向扭转，头部回转形成贯穿颈→腰→腿的柔和 S 形。',
        pitfall: '注意骨盆与肩膀反向倾斜幅度符合人体工学，不要扭成断裂橡皮人。',
        promptGuide: '人物重心压在后侧腿上形成自然胯部倾斜，上半身反向微扭并回眸望向镜头，从下颌、肩背到腰臀与腿部连成一道舒展流畅的 S 形轮廓线。',
      },
      {
        id: 's-road',
        title: '蜿蜒道路 / 河岸纵深',
        tags: ['电影叙事', '安静留白'],
        ratios: ['16:9', '21:9'],
        shotType: '大远景 / 全景',
        cameraHint: '略高于人眼的俯视远眺',
        placement: '小路、溪流、铁轨或堤坝呈 S 形由近端蜿蜒延伸向远方天际线，人物行进在曲线转折点。',
        pitfall: '曲线转折处放主体或亮光，视线才不会顺着路直接溜出画框。',
        promptGuide: '略高的远眺机位，一条柔和发光的乡间小路/河岸以 S 形由左下近景蜿蜒穿过画面走向远方暮色，人物站在中景弯曲处拉长剪影。',
      },
      {
        id: 's-ribbon',
        title: '飘带 / 长发曲线引导',
        tags: ['杂志封面', '强视觉冲击'],
        ratios: ['2:3', '1:1'],
        shotType: '半身 / 全身',
        cameraHint: '中景抓拍风动瞬间',
        placement: '长围巾、发带、烟雾或裙摆随风甩出流畅 S 形，把视线串过身体直达脸部。',
        pitfall: '全图只定 1–2 条主曲线即可，别每根丝带都乱飞变成杂乱线条。',
        promptGuide: '阵风吹拂下，长围巾/披帛在空中舒展出一道醒目的 S 形长弧，从前景边缘轻盈掠过人物身前并将视线自然带回面部眼神。',
      },
    ],
  },
  {
    id: 'leading-lines',
    code: 'C08',
    group: 'geometry',
    groupLabel: '几何动线',
    name: '引导线与一点透视',
    en: 'LEADING LINES',
    summary: '用建筑、路面、栏杆与光束组成无形箭头，强制锁定观者目光。',
    svgKey: 'leading',
    atlasRelPath: '01-composition-logic/015-引导线构图.png',
    playbooks: [
      {
        id: 'lead-corridor',
        title: '长廊 / 站台灭点汇聚',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['16:9', '2:3'],
        shotType: '全景 / 中全景',
        cameraHint: '贴近地面或人眼高度正对通道纵深',
        placement: '两侧墙面、地砖线、灯带或铁轨全部指向画框深处唯一灭点，人物恰好站在灭点前。',
        pitfall: '灭点不要贴死在画框最边角，且确保人物面部清晰脱离背景杂线。',
        promptGuide: '站台/长廊纵深透视，两侧整齐的柱列、顶灯与地面导盲线全部向深处一点汇聚，人物立于汇聚焦点前方，身后拉出修长透视影。',
      },
      {
        id: 'lead-rail',
        title: '栏杆 / 屋檐斜线指向人脸',
        tags: ['电影叙事', '安静留白'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 近景',
        cameraHint: '沿栏杆纵轴斜贴着拍摄',
        placement: '一条清晰的扶手、桌沿或窗台从前景近端斜插向人物下颌/眼睛附近。',
        pitfall: '线条最好停在脸旁而不是直接“穿刺”过人物头部（视觉忌讳穿头线）。',
        promptGuide: '贴近木质栏杆/书桌边缘的低斜视角，清晰的线条从近处虚化边缘一直延展并温柔止于主体肩颈与视线旁，牢牢牵引目光。',
      },
      {
        id: 'lead-beam',
        title: '逆光光束引导',
        tags: ['强视觉冲击', '电影叙事'],
        ratios: ['2:3', '16:9'],
        shotType: '中景 / 全景',
        cameraHint: '背光/侧逆光，空气中带微尘或雾气',
        placement: '透过高窗、林间或缝隙倾泻的丁达尔光柱斜穿暗部，直接打亮主体轮廓。',
        pitfall: '背景暗部需留出层次，别为了衬光束把全图死黑压扁。',
        promptGuide: '斜射的丁达尔光束穿过微尘浮动的半暗空间，像舞台聚光箭矢一样从高窗倾泻而下，精准切亮人物发梢、肩线与地面一小片光斑。',
      },
    ],
  },

  // === 景深框架 (depth) ===
  {
    id: 'frame-in-frame',
    code: 'C09',
    group: 'depth',
    groupLabel: '景深框架',
    name: '框中框构图',
    en: 'FRAME IN FRAME',
    summary: '用画内的门窗、镜子或枝叶二次构图，制造故事私密感与空间层级。',
    svgKey: 'frame',
    atlasRelPath: '01-composition-logic/014-框中框构图.png',
    playbooks: [
      {
        id: 'frame-window',
        title: '门窗建筑画框',
        tags: ['电影叙事', '安静留白'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 远景',
        cameraHint: '从暗室内透过亮窗/门洞向外看（或反之）',
        placement: '四周暗色调墙体或门框围出矩形内框，明亮处的人物被框成一幅独立画中画。',
        pitfall: '内框和外框要尽量保持横平竖直，除非刻意追求倾斜偷窥感。',
        promptGuide: '从昏暗安静的室内透过木质方窗/门洞向外拍摄，暗色边框自然围出画中画内框，受光清晰的人物位于窗框中心，明暗冷暖自然区分内外空间。',
      },
      {
        id: 'frame-mirror',
        title: '车窗 / 镜子反射框',
        tags: ['电影叙事', '人像特写'],
        ratios: ['2:3', '16:9'],
        shotType: '近景 / 中近景',
        cameraHint: '微斜角度拍镜面或雨滴玻璃，避免正中穿帮',
        placement: '主体映在车窗、穿衣镜或化妆镜框内，边缘带有灰尘、水珠或另一侧环境倒影。',
        pitfall: '明确写清“主体在镜面里”或“透过玻璃看里面”，防止 AI 把倒影和本体画混。',
        promptGuide: '通过带细微雨滴与城市散景倒影的车窗玻璃向内拍摄，窗框成为画中框，车内暖光下人物的侧脸清晰显现于玻璃后方。',
      },
      {
        id: 'frame-foliage',
        title: '花枝 / 帘幕自然框',
        tags: ['安静留白', '杂志封面'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 中景',
        cameraHint: '镜头紧贴前景花叶或薄纱帘幕拍摄',
        placement: '虚化的花枝、垂帘或前景光斑自然环抱画面四角，形成柔和半开放式花窗。',
        pitfall: '自然框占比控制在 20%–35%，务必保持中心人物清晰干净。',
        promptGuide: '镜头轻贴半透明纱帘与浅焦花枝向前拍摄，虚化的柔和前景在画面边缘形成半封闭自然画框，主体清晰沐浴在温柔午后光中。',
      },
    ],
  },
  {
    id: 'fg-mg-bg',
    code: 'C10',
    group: 'depth',
    groupLabel: '景深框架',
    name: '前中后景纵深',
    en: 'FG / MG / BG DEPTH',
    summary: '清晰拉开三层空间厚度，瞬间消灭“人物贴背景板”的廉价 AI 感。',
    svgKey: 'layers',
    atlasRelPath: '01-composition-logic/065-前中后景构图.png',
    playbooks: [
      {
        id: 'layers-nature',
        title: '近景虚叶 + 中景人 + 远景城',
        tags: ['电影叙事', '杂志封面'],
        ratios: ['16:9', '2:3'],
        shotType: '中全景 / 环境人像',
        cameraHint: '浅景深，焦点精确锁在中景人物眼神',
        placement: '前景虚化绿植或栏杆压一角，中景主体清晰受光，远景低对比城市天际线淡入雾气。',
        pitfall: '三层明度要错开（例如暗前景→亮中景→柔灰远景），不要三层一样花。',
        promptGuide: '明确的三层空间纵深：最前景左下角为大光斑虚化的暗色枝叶，中景人物锐利受光，远景城市天际线退入柔和空气透视薄雾中。',
      },
      {
        id: 'layers-table',
        title: '桌面道具前景 + 人物 + 窗外',
        tags: ['电影叙事', '安静留白'],
        ratios: ['16:9', '2:3'],
        shotType: '中近景 / 咖啡馆景',
        cameraHint: '低贴桌面高度平望对面座位',
        placement: '桌沿的杯子/书本/花瓶略虚化占前下角，对面人物居中偏侧，背后大窗显出街景散景。',
        pitfall: '桌面道具要贴合生活逻辑并压在画面下缘，避免挡住人物嘴巴和下巴。',
        promptGuide: '贴近木质桌面高度的对坐视角，前景略虚的咖啡杯与摊开书页点缀下缘，中景人物放松望向镜头，背后落地窗外是暖光虚化的雨后街道。',
      },
      {
        id: 'layers-crowd',
        title: '人群剪影前景穿透',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['16:9', '21:9'],
        shotType: '中全景',
        cameraHint: '混在人群中透过肩缝抢拍',
        placement: '暗色虚化的路人肩背在前景留出一条 V 形豁口，锐利受光的主角正好落在豁口正中。',
        pitfall: '路人剪影必须无五官细节、彻底虚化且与主角拉开色温差。',
        promptGuide: '穿过暗色虚化行人肩背之间的缝隙拍摄，前景移动的路人剪影压低存在感，唯有缝隙中央的主角锐利静止、沐浴清晰主光。',
      },
    ],
  },
  {
    id: 'ots-dirty',
    code: 'C11',
    group: 'depth',
    groupLabel: '景深框架',
    name: '过肩与脏前景镜头',
    en: 'OTS / DIRTY SINGLE',
    summary: '在边缘塞入另一人的肩背或物体，立刻拥有电影级临场感与故事感。',
    svgKey: 'ots',
    atlasRelPath: '06-film-frame/305-过肩构图.png',
    playbooks: [
      {
        id: 'ots-dialog',
        title: '过肩对话 / 凝视视角',
        tags: ['双人张力', '电影叙事'],
        ratios: ['16:9', '21:9'],
        shotType: '近景 / 过肩镜头',
        cameraHint: '贴近前景人物后肩一侧拍摄',
        placement: '前景人物虚化后脑与肩线占一侧边缘 1/4，清晰焦点落在对面人物微动的眼神上。',
        pitfall: '前景肩膀不能太靠中间把对面人物的嘴脸吞掉。',
        promptGuide: '经典电影过肩镜头：前景一侧占约四分之一的虚化背影与肩颈线条作为视觉锚点，焦点锐利落在对面受光主体略带情绪的眉眼上。',
      },
      {
        id: 'ots-dirty-single',
        title: '脏单人镜头（物体压边）',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['16:9', '2:3'],
        shotType: '中近景',
        cameraHint: '故意不让构图太干净，留前景边角遮挡',
        placement: '画面虽只有一人，但近处边缘刻意带入一截门柱、灯罩或货架边缘形成呼吸压迫。',
        pitfall: '前景物要暗且虚，明确为故事环境的一部分而非贴纸废边。',
        promptGuide: '富有临场感的脏单人电影镜头，主体位于受光区中偏侧，画面一侧边缘刻意被虚化的暗色墙角/货架轻微切入，增强真实在场感。',
      },
      {
        id: 'ots-gap',
        title: '门缝 / 书架窥视感',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['16:9', '2:3'],
        shotType: '中景 / 窥视',
        cameraHint: '远距离长焦从狭缝透视压缩',
        placement: '左右两侧大面积暗色遮挡只留中间一道竖向缝隙，主角独自在缝隙光区中。',
        pitfall: '缝隙太窄会变纯粹黑边，保持约占画面宽度 40%–55% 最舒适。',
        promptGuide: '透过半掩的门缝/书架间狭长空隙向外长焦拍摄，两侧大幅暗影挤压出中间约一半宽度的清晰视窗，主体在缝隙光区中不经意侧首。',
      },
    ],
  },
  {
    id: 'fill-frame',
    code: 'C12',
    group: 'depth',
    groupLabel: '景深框架',
    name: '填满画面特写',
    en: 'FILL THE FRAME',
    summary: '大胆裁切边缘、消灭多余背景，把情绪与材质密度拉到爆表。',
    svgKey: 'fill',
    atlasRelPath: '01-composition-logic/012-填满画面构图.png',
    playbooks: [
      {
        id: 'fill-eyes',
        title: '裁切额头情绪眼神特写',
        tags: ['人像特写', '强视觉冲击'],
        ratios: ['2:3', '16:9'],
        shotType: '大特写',
        cameraHint: '近距离平视，浅景深只留虹膜锐利',
        placement: '大胆裁掉头顶发际线以上部分，让双眼稳稳落在上三分线，情绪扑面而来。',
        pitfall: '不要把下巴尖切得尴尬，留住下巴或直接只裁到唇/鼻上方，态度要坚决。',
        promptGuide: '大胆裁切的大特写肖像，切去头顶上方多余留白，让细腻受光的双眸与睫毛高光稳落上三分线并填满大半画幅，视线极具穿透力。',
      },
      {
        id: 'fill-texture',
        title: '服装纹理 / 配饰满框压迫',
        tags: ['杂志封面', '人像特写'],
        ratios: ['2:3', '3:4'],
        shotType: '特写 / 局部',
        cameraHint: '微距质感侧光，放大织物/金属反光',
        placement: '礼服蕾丝、针织毛线、金属扣件与锁骨肌肤几乎铺满画框，突出奢华工艺感。',
        pitfall: '侧光切出材质起伏，平光打上去满框就会变成一片糊掉的色块。',
        promptGuide: '满画幅时尚细节特写，细腻的织物纹理、金属配饰与柔光肌肤几乎填满四边，靠清晰侧光拉开层次与高级商业质感。',
      },
      {
        id: 'fill-duo',
        title: '双人贴脸满画幅',
        tags: ['双人张力', '人像特写'],
        ratios: ['2:3', '1:1'],
        shotType: '大特写 / 双人',
        cameraHint: '极近距离贴合双人视线',
        placement: '两张面孔交错挤满整个画框，额头或发丝几乎相触，表达亲密或剑拔弩张。',
        pitfall: '明确两人一前一后、一高一低的微差与各自朝向，防五官黏连融合。',
        promptGuide: '极近距离的双人满框特写，两人错落微倾几乎填满画面，前侧脸颊清晰受光、另一人略退半步微侧眸，情感张力瞬间拉满。',
      },
    ],
  },

  // === 杂志版式 (editorial) ===
  {
    id: 'cover-layout',
    code: 'C13',
    group: 'editorial',
    groupLabel: '杂志版式',
    name: '杂志封面版式',
    en: 'EDITORIAL COVER',
    summary: '为刊头、副标与人像预留真实排版层次，做出真正的时装大片味。',
    svgKey: 'cover',
    atlasRelPath: '03-editorial-advertising/160-封面版式.png',
    playbooks: [
      {
        id: 'cov-depth',
        title: '刊头压发丝景深叠层',
        tags: ['杂志封面', '强视觉冲击'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 胸像',
        cameraHint: '平视微仰，头顶留出刊头横带高度',
        placement: '巨型刊头字母横跨画面上方，人物头顶/发冠微微遮挡刊头笔画形成前后景穿插。',
        pitfall: '不要把刊头字直接压在眼睛或嘴巴上，只让发顶与额饰轻压字母下沿。',
        promptGuide: '时尚杂志封面构图，上方横贯大号无衬线刊头，人物头顶与微扬发丝轻轻遮挡在刊头文字前方形成真实景深叠层，面部完全清晰无遮挡。',
      },
      {
        id: 'cov-full',
        title: '低机位全身大衣出血',
        tags: ['杂志封面', '强视觉冲击'],
        ratios: ['2:3', '3:4'],
        shotType: '全身 / 低机位',
        cameraHint: '低机位略仰拍，拉长廓形展开外套',
        placement: '大衣下摆或裙裾迈步飞扬微破底边/侧边，配足双脚接触点，上部左右留副标题区。',
        pitfall: '静止对称站着一定像服装立绘，必须给重心转移和一条斜向对角动势。',
        promptGuide: '低机位略仰拍杂志全身大片，模特迈步转肩令长款外套下摆舒展扬起并轻触画面边缘，双脚承重明确，左右洁净留白用于副标排布。',
      },
      {
        id: 'cov-offset',
        title: '七分身偏置留字栏',
        tags: ['杂志封面', '安静留白'],
        ratios: ['2:3', '3:4'],
        shotType: '七分身（裁到大腿中段）',
        cameraHint: '平视略偏侧，洁净影棚纸感背景',
        placement: '人物整体偏向左侧或右侧三分之二，另一侧自上而下排布利落的目录/引语文字栏。',
        pitfall: '七分身别把关节（膝盖/脚踝）卡在底边裁断线上，裁在大腿中段最专业。',
        promptGuide: '干净影棚纸背杂志封面，人物七分身裁至大腿中段并偏向画面右侧，左侧垂直留出整洁低干扰排字栏用于刊号与简短导语。',
      },
      {
        id: 'cov-minimal',
        title: '复古极简大留白大片',
        tags: ['杂志封面', '安静留白'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 全身',
        cameraHint: '柔漫射棚光或细腻胶片质感',
        placement: '极低饱和纸面背景 + 极克制小物与单色系穿搭，靠神态、姿态和留白呼吸取胜。',
        pitfall: '不要为了“丰富”硬塞一堆花哨小装饰，减法才是这种封面的魂。',
        promptGuide: '极简高定杂志大片，温暖米白/冷灰纸感纯色背景留出大面积干净呼吸，人物配色统一克制，仅靠柔美侧光与微妙神情撑起画面重心。',
      },
    ],
  },
  {
    id: 'mondrian-grid',
    code: 'C14',
    group: 'editorial',
    groupLabel: '杂志版式',
    name: '蒙德里安色块分割',
    en: 'MODULAR COLOR BLOCK',
    summary: '用硬边几何色块或分格框把画面切成现代设计感满满的构成海报。',
    svgKey: 'mondrian',
    atlasRelPath: '03-editorial-advertising/146-蒙德里安版式.png',
    playbooks: [
      {
        id: 'mon-block',
        title: '硬边色块拼接背景',
        tags: ['杂志封面', '强视觉冲击'],
        ratios: ['2:3', '3:4'],
        shotType: '半身 / 七分身',
        cameraHint: '平视正侧面，弱化深透视突出平面感',
        placement: '背景由 3–4 块硬边高辨识度色块垂直/水平分割，人物跨过色块边界成为统一锚点。',
        pitfall: '色块数量控制在 3–4 色内且明度有层次，别变成乱糟糟的彩虹格子。',
        promptGuide: '平面构成海报风格，背景以利落硬边的垂直与水平大色块拼接分割，主体清晰跨越色块接缝处并保留细微跨层投影增强设计感。',
      },
      {
        id: 'mon-comic',
        title: '多格分镜拼贴海报',
        tags: ['强视觉冲击', '杂志封面'],
        ratios: ['2:3', '16:9'],
        shotType: '混合景别',
        cameraHint: '主大格配 2–3 个局部细节小格',
        placement: '主人物大图居中偏侧或跨格破框，辅助小格放眼神特写、手部动作或环境空镜。',
        pitfall: '各小格之间的角色服装与色温必须完全一致，边框留统一白缝/黑缝。',
        promptGuide: '克制的现代杂志多格拼贴版式，一张大幅主体肖像作为核心视觉，旁侧整齐排布 2–3 个带细框的局部特写格（眼神/手势/道具），主体轻微破框而出。',
      },
      {
        id: 'mon-window',
        title: '窗格 / 建筑几何色块背景',
        tags: ['电影叙事', '安静留白'],
        ratios: ['2:3', '16:9'],
        shotType: '中景 / 半身',
        cameraHint: '正交平视，捕捉现代建筑网格',
        placement: '用真实的落地窗格、瓷砖墙、彩色玻璃或建筑外立面线条充当天然蒙德里安网格。',
        pitfall: '人物位置避开正对头部劈开的深色粗框线。',
        promptGuide: '正交平视现代建筑立面/大型窗格，干净的横竖结构线把玻璃与天色切分成几何色块阵列，人物坐在干净的一格之内安静打破几何秩序。',
      },
    ],
  },

  // === 东方留白 (eastern) ===
  {
    id: 'corner-ma',
    code: 'C15',
    group: 'eastern',
    groupLabel: '东方留白',
    name: '边角式构图',
    en: 'CORNER WEIGHT',
    summary: '源自宋画“马一角、夏半边”：实景聚一角，大虚融天地。',
    svgKey: 'corner',
    atlasRelPath: '07-chinese-composition/323-边角式构图.png',
    playbooks: [
      {
        id: 'cor-mist',
        title: '左下人物 + 右上雾空月夜',
        tags: ['安静留白', '电影叙事'],
        ratios: ['2:3', '16:9'],
        shotType: '全景 / 远景',
        cameraHint: '平远视角，轻柔空气雾气渐隐',
        placement: '山石、栏杆或屋角带着人物聚在左下角，右上大片区域渐入薄雾、云气或夜空孤月。',
        pitfall: '角隅实景边缘需有渐隐过渡，不要像一刀切出来的贴纸直角。',
        promptGuide: '东方边角式构图：人物倚立于画面左下角延伸出的石阶/檐角之上，细节沉实清晰；右上三分之二大幅渐隐入空灵雾气与柔和月夜留白中。',
      },
      {
        id: 'cor-branch',
        title: '檐角探枝垂落',
        tags: ['安静留白', '杂志封面'],
        ratios: ['2:3', '3:4'],
        shotType: '中景 / 半身',
        cameraHint: '平视略仰，利用右上/左上垂枝呼应',
        placement: '一枝古梅、紫藤或枫枝从上边角斜探而下，与另一角的人物视线隔空呼应。',
        pitfall: '枝干要有疏密和转折呼吸，留白处保持洁净不乱飞碎花。',
        promptGuide: '画面左上角斜探出一枝带柔和光影的疏朗花枝轻轻压向留白区，右下侧人物微微仰眸与枝梢隔空呼应，形成轻盈优雅的对角平衡。',
      },
      {
        id: 'cor-peak',
        title: '高远仰视孤峰 / 高楼',
        tags: ['强视觉冲击', '安静留白'],
        ratios: ['2:3', '9:16'],
        shotType: '竖幅全景 / 仰拍',
        cameraHint: '竖幅强仰角，突出垂直拔地感',
        placement: '巨大山壁或都市摩天楼从一侧脚底直耸入云，留出另一侧高空形成悬殊势能。',
        pitfall: '高耸实体底部需留给人物或小建筑做尺度锚点，才有宏伟感。',
        promptGuide: '竖幅高远仰拍构图，险峻峭壁或现代巨构沿着左侧拔地而起直插云空，底部小小的行者剪影标定尺度，右侧留出大片开阔天空呼吸。',
      },
    ],
  },
  {
    id: 'void-ink',
    code: 'C16',
    group: 'eastern',
    groupLabel: '东方留白',
    name: '留白与计白当黑',
    en: 'VOID & INK BALANCE',
    summary: '以极白或极暗吞没次要轮廓，只留最动人的神韵与光边。',
    svgKey: 'void',
    atlasRelPath: '07-chinese-composition/326-留白构图.png',
    playbooks: [
      {
        id: 'void-snow',
        title: '白雪 / 强逆光融边',
        tags: ['安静留白', '杂志封面'],
        ratios: ['2:3', '16:9'],
        shotType: '中景 / 半身',
        cameraHint: '高调柔逆光，曝光略微过曝通透',
        placement: '白色衣角、雪地与天空自然融成一片，仅留深色瞳孔、发梢与一抹低饱和点缀色跳脱出来。',
        pitfall: '融边不能把五官糊丢，脸部瞳孔与唇角依然要有细腻清晰的对比锚点。',
        promptGuide: '高调留白美学，柔和逆光下人物浅色衣摆与漫天雪雾轻轻融为一体，唯有清晰温暖的双瞳、发丝线条与一点醒目配色锚定视觉中心。',
      },
      {
        id: 'void-night',
        title: '黑夜单灯暗部吞没',
        tags: ['电影叙事', '强视觉冲击'],
        ratios: ['2:3', '16:9'],
        shotType: '中近景 / 半身',
        cameraHint: '低调布光，唯一近距点光源塑形',
        placement: '背景与次要衣褶隐入深邃暗部负空间，靠一盏灯笼、台灯或屏幕微光切出面部与指尖。',
        pitfall: '暗部保留极弱的环境冷色层次，绝不死黑一块；双眼务必清晰可见。',
        promptGuide: '低调电影夜色构图，大面积深邃暗影化作沉默的负空间，唯一温暖单灯在近旁温柔照亮人物面部、双眼与指尖轮廓，过渡克制高级。',
      },
      {
        id: 'void-sparse',
        title: '水墨疏密呼吸',
        tags: ['安静留白', '杂志封面'],
        ratios: ['2:3', '16:9'],
        shotType: '全身 / 中景',
        cameraHint: '轻盈平面与柔雾层次结合',
        placement: '“密处不透风，疏处可走马”：精致配饰/衣纹集中于一处，周围大段素雅空灵放空。',
        pitfall: '切忌满画面平均分配同样密度的细节，平均等于没有重点。',
        promptGuide: '讲究疏密节奏的东方留白插画，精致复杂的衣纹、发饰与细节集中在主体胸肩处，外围衣摆与背景化作大段疏朗空灵的淡墨柔雾渐隐。',
      },
    ],
  },
];

export function scanLocalAtlas(workspaceDir: string): AtlasScanResult {
  const atlasRoot = path.join(workspaceDir, '构图图鉴');
  const categories: AtlasCategory[] = [];
  const items: AtlasItem[] = [];
  if (!fs.existsSync(atlasRoot)) {
    return { categories, items, total: 0 };
  }
  const dirs = fs
    .readdirSync(atlasRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  for (const dirName of dirs) {
    const dirPath = path.join(atlasRoot, dirName);
    const files = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((f) => f.isFile() && ALLOWED_IMAGE_EXTS.has(path.extname(f.name).toLowerCase()))
      .map((f) => f.name)
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    if (files.length === 0) continue;
    categories.push({
      id: dirName,
      label: ATLAS_DIR_LABELS[dirName] || dirName,
      count: files.length,
    });
    for (const file of files) {
      const stem = file.replace(/\.[^/.]+$/, '');
      const m = stem.match(/^(\d+)-(.+)$/);
      items.push({
        relPath: `${dirName}/${file}`,
        categoryId: dirName,
        code: m ? m[1] : '',
        name: m ? m[2] : stem,
      });
    }
  }
  return { categories, items, total: items.length };
}

function isPathInside(target: string, root: string): boolean {
  const normTarget = path.resolve(target).toLowerCase();
  const normRoot = path.resolve(root).toLowerCase();
  return normTarget === normRoot || normTarget.startsWith(normRoot + path.sep);
}

export function resolveSafeImagePath(
  workspaceDir: string,
  outputDir: string,
  inputPath: string,
): string | null {
  if (!inputPath || typeof inputPath !== 'string') return null;
  const trimmed = inputPath.trim();
  if (!trimmed) return null;

  const atlasRoot = path.join(workspaceDir, '构图图鉴');
  const candidate = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(atlasRoot, trimmed);

  const allowed =
    isPathInside(candidate, workspaceDir) ||
    isPathInside(candidate, outputDir);
  if (!allowed) return null;

  const ext = path.extname(candidate).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) return null;
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return null;
  return candidate;
}

export function readSafeImageDataUri(
  workspaceDir: string,
  outputDir: string,
  inputPath: string,
  maxBytes = 8 * 1024 * 1024,
): string | null {
  const resolved = resolveSafeImagePath(workspaceDir, outputDir, inputPath);
  if (!resolved) return null;
  const stat = fs.statSync(resolved);
  if (stat.size === 0 || stat.size > maxBytes) return null;
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const buf = fs.readFileSync(resolved);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function mergeCompositionsWithCustom(
  customPlaybooks: CustomCompositionPlaybook[],
): CuratedComposition[] {
  const safeCustom = Array.isArray(customPlaybooks) ? customPlaybooks : [];
  return CURATED_COMPOSITIONS.map((c) => {
    const extras: CompositionPlaybook[] = safeCustom
      .filter((p) => p.compositionId === c.id)
      .map((p) => ({
        id: p.id,
        title: p.title,
        tags: Array.isArray(p.tags) ? p.tags : [],
        ratios: Array.isArray(p.ratios) && p.ratios.length > 0 ? p.ratios : ['2:3'],
        shotType: p.shotType || '',
        cameraHint: p.cameraHint || '',
        placement: p.placement || '',
        pitfall: p.pitfall || '',
        promptGuide: p.promptGuide || '',
        isCustom: true,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));
    return {
      ...c,
      playbooks: [...c.playbooks, ...extras],
    };
  });
}
