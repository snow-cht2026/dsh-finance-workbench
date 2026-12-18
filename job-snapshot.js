// 岗位快照数据：由 dsh-finance-workbench 插件维护（自动刷新 / 手动刷新）。
// 规范：只收录联网检索来源中真实存在的岗位，禁止编造；无真实链接不收录。
// 刷新时会自动更新 SNAPSHOT_META.queryDate / queryTime 与 refreshedAt。
const SNAPSHOT_META = {
  "queryDate": "2026-12-18",
  "queryTime": "11:14",
  "keywords": "2026 AI研发 北京",
  "channels": "ncss.cn / jobs.bytedance.com / zhaopin.meituan.com / talent.alibaba.com / 北京交通大学就业资讯网 / 超级简历 WonderCV / BOSS直聘 / 移动支付网(转载银行科技研究社)",
  "note": "联网检索的真实岗位快照，非实时数据，请自行核实真实性与时效性",
  "refreshedAt": "2026-12-18T03:14:45.410Z",
  "refreshTrigger": "manual",
  "refreshQueries": [
    "2026 AI研发 北京 招聘"
  ],
  "refreshModel": "deepseek-flash"
};

const SNAPSHOT = [
  {
    "org": "智能技术中心",
    "role": "大模型算法工程师",
    "line": "技术研发",
    "city": "—",
    "salary": "面议",
    "status": "在招",
    "pub": "2026年",
    "req": "智能技术中心招聘大模型算法工程师，岗位标注2026年；具体职责、学历与经验要求来源未列明，需以官方页面为准。",
    "src": "ncss.cn",
    "link": "https://www.ncss.cn/student/m/jobs/FQmyqzAfoUftM95a6EcwJk/detail.html?type=null#1"
  },
  {
    "org": "TikTok",
    "role": "大模型算法研究员（多模态与Code AI方向）",
    "line": "技术研发",
    "city": "—",
    "salary": "面议",
    "status": "在招",
    "pub": "近期活跃",
    "req": "TikTok AI创新中心筋斗云人才计划，从事大模型算法研究，方向为多模态与Code AI；学历与经验要求来源未列明。",
    "src": "jobs.bytedance.com",
    "link": "https://jobs.bytedance.com/campus/position/7508599952702097682/detail?spread=7HQS1SD#1"
  },
  {
    "org": "美团",
    "role": "大模型 Agent 算法工程师（LongCat 医疗健康方向）",
    "line": "技术研发",
    "city": "—",
    "salary": "面议",
    "status": "在招",
    "pub": "近期活跃",
    "req": "美团招聘大模型Agent算法工程师，聚焦LongCat医疗健康方向；具体任职要求与工作地点来源未列明。",
    "src": "zhaopin.meituan.com",
    "link": "https://zhaopin.meituan.com/web/position/detail?jobUnionId=4556168293#1"
  },
  {
    "org": "阿里巴巴",
    "role": "多模态大模型与 Agent 算法专家",
    "line": "技术研发",
    "city": "北京/杭州",
    "salary": "面议",
    "status": "在招",
    "pub": "近期活跃",
    "req": "千问事业部招聘多模态大模型与Agent算法专家，工作地北京/杭州；具体学历与经验要求来源未列明。",
    "src": "talent.alibaba.com",
    "link": "https://talent.alibaba.com/off-campus/position-detail?lang=zh&positionId=100057760003#1"
  },
  {
    "org": "网联清算有限公司（央行所属·金融基础设施）",
    "role": "AI研发工程师（2027校招）",
    "line": "金融基础设施",
    "city": "北京",
    "salary": "六险二金",
    "status": "在招",
    "pub": "2026-12-15",
    "req": "中国人民银行所属企业、金融基础设施运营机构，全球交易笔数最大的零售支付清算机构；2027校招AI研发工程师，面向人工智能/计算机/软件工程硕士；报名 2026-12-10 至 2027-01-04。",
    "src": "北京交通大学就业资讯网",
    "link": "http://job.bjtu.edu.cn/f/recruitmentinfo/show?recruitmentId=3c4416e4ac874633967a917d856ead26"
  },
  {
    "org": "中国金融电子化集团·中金国信科技（央行直属）",
    "role": "AI算法应用工程师（27秋招）",
    "line": "金融基础设施",
    "city": "北京",
    "salary": "六险两金+人才公寓",
    "status": "在招",
    "pub": "2026-11-25",
    "req": "央行直属金融数字基础设施运营机构所属单位；AI算法应用工程师，面向计算机/人工智能/数学/统计/电子信息专业，工作地点北京/西安/武汉；网申截止 2027-03-31。",
    "src": "超级简历 WonderCV",
    "link": "https://www.wondercv.com/xiaozhao/chinagolden-2027-campus-recruitment-22024-fad437/"
  },
  {
    "org": "中国金融电子化集团（央行直属）",
    "role": "金融科技研发岗（27秋招）",
    "line": "金融基础设施",
    "city": "北京",
    "salary": "六险两金+人才公寓",
    "status": "在招",
    "pub": "2026-11-25",
    "req": "央行直属，参与国家级金融基础设施建设、央行重点课题与金融标准制定；金融科技研发岗，面向计算机/软件工程/网络空间安全等；网申截止 2027-03-31。",
    "src": "超级简历 WonderCV",
    "link": "https://www.wondercv.com/xiaozhao/chinagolden-2027-campus-recruitment-22024-fad437/"
  },
  {
    "org": "建信金融科技（建设银行全资子公司）",
    "role": "NLP算法工程师",
    "line": "AI研发",
    "city": "北京·西城",
    "salary": "面议",
    "status": "在招",
    "pub": "半年前活跃",
    "req": "国有大型商业银行首家金融科技公司；参与基础技术中心创新实验室NLP算法工作，文本分类/语义理解/信息抽取，搭建对话系统、推荐系统与语义检索核心引擎；要求NLP经验，硕士，1-3年。",
    "src": "BOSS直聘",
    "link": "https://www.zhipin.com/job_detail/14142b36f3e3ba423nd72NS0GVI~.html"
  },
  {
    "org": "北银金融科技（北京银行全资子公司）",
    "role": "AI算法工程师（智能体方向）",
    "line": "AI研发",
    "city": "北京·海淀",
    "salary": "面议",
    "status": "在招",
    "pub": "4月内活跃",
    "req": "硕士，3-5年；智能体架构与范式创新，Tool-Use/Memory/Planning/Reflection组件编排，多智能体协同框架，面向金融政务多轮复杂会话的深度意图理解。",
    "src": "BOSS直聘",
    "link": "https://www.zhipin.com/job_detail/85a2f425df63b0760nZ53tS6EFdT.html"
  },
  {
    "org": "北银金融科技（北京银行全资子公司）",
    "role": "AI平台开发工程师",
    "line": "AI研发",
    "city": "北京",
    "salary": "面议",
    "status": "在招",
    "pub": "半年前活跃",
    "req": "本科，3-5年；LLM预训练/微调/对齐、量化剪枝推理加速，企业级RAG链路（Embedding/检索/重排），LangChain/LangGraph智能体，K8s上高并发推理服务与向量数据库。",
    "src": "BOSS直聘",
    "link": "https://www.zhipin.com/job_detail/337ce438eaf37c6903J82Nu1FFBX.html"
  },
  {
    "org": "北银金融科技（北京银行全资子公司）",
    "role": "语音处理算法工程师",
    "line": "AI研发",
    "city": "北京·海淀",
    "salary": "面议",
    "status": "在招",
    "pub": "近期",
    "req": "本科及以上，计算机/统计/通信相关；语音算法设计与开发，语音数据预处理、特征工程、模型训练与评估；Python。",
    "src": "BOSS直聘",
    "link": "https://www.zhipin.com/job_detail/84667a53c83588641Hd52t60ElpY.html"
  },
  {
    "org": "工商银行（总行）",
    "role": "人工智能研发 / AI大模型算法研究（社招）",
    "line": "AI研发",
    "city": "北京",
    "salary": "面议",
    "status": "在招",
    "pub": "2026年在招",
    "req": "国有大行总行信息科技类社招，多个AI相关岗位：智能研发、数据智能体研发、人工智能研发、AI安全、大模型算法研究、AI应用研发；含智能体建设、金融场景模型训练调优、AI安全管控。",
    "src": "移动支付网(转载银行科技研究社)",
    "link": "https://m.mpaypass.com.cn/news/202611/16110638.html"
  },
  {
    "org": "浦发银行（科技发展部）",
    "role": "人工智能算法/平台/应用/评测/安全（社招）",
    "line": "AI研发",
    "city": "北京/上海",
    "salary": "面议",
    "status": "在招",
    "pub": "2026年在招",
    "req": "科技发展部在招AI岗位群：人工智能算法、人工智能平台、人工智能应用、人工智能评测、人工智能安全、数智运营开发等。",
    "src": "移动支付网(转载银行科技研究社)",
    "link": "https://m.mpaypass.com.cn/news/202611/16110638.html"
  },
  {
    "org": "神州信息（A股上市·金融科技）",
    "role": "金融算法工程师",
    "line": "AI研发",
    "city": "北京",
    "salary": "面议",
    "status": "在招",
    "pub": "近期",
    "req": "硕士，1-3年；NLP算法研发（文本分类、实体识别、语义理解），大规模预训练模型（BERT/GPT）调优部署，特征工程；将算法落地到银行运营、营销精准度与风控智能化场景。",
    "src": "BOSS直聘",
    "link": "https://www.zhipin.com/job_detail/b3b9b33cf3e9936d03Z93Ni9GVtW.html"
  },
  {
    "org": "建信金融科技（建设银行全资子公司）",
    "role": "AI产品经理/智能体开发工程师（北京事业群）",
    "line": "AI研发",
    "city": "北京",
    "salary": "面议",
    "status": "往期/已截止",
    "pub": "2026-11（已下线）",
    "req": "9月启动人工智能/网络安全/量子科技社招28人，北京事业群含AI产品经理、解决方案架构师等；帖子在高校人才网标注\"已下线\"，请以官方渠道为准。",
    "src": "高校人才网",
    "link": "https://www.gaoxiaojob.com/announcement/job-list?id=428994"
  },
  {
    "org": "中国金融电子化集团有限公司",
    "role": "系统开发岗（AI应用落地）",
    "line": "金融基础设施",
    "city": "北京·西城",
    "salary": "17-22K/月",
    "status": "往期/已截止",
    "pub": "2026-11-27",
    "req": "央行直属金融数字基础设施运营机构，硕士，计算机/电子信息类；负责私有云/混合云搭建、AI应用场景落地研发；该批次申请截止2026-12-14，已过期，可关注27秋招批次。",
    "src": "湖南大学就业信息网",
    "link": "https://scc.hnu.edu.cn/detail/job?id=3308316"
  }
];
