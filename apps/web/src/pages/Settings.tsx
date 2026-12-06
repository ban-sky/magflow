import { PageHeader } from '../components/ui.js';

const ENV_ROWS: { key: string; note: string }[] = [
  { key: 'PORT', note: 'HTTP 端口，默认 8080' },
  { key: 'DATABASE_PATH', note: 'SQLite 文件路径，默认 ./data/magflow.db，Docker 中建议放 /data' },
  { key: 'JWT_SECRET', note: '可选，>=32 字符；不填则首次启动自动生成并存入数据库' },
  { key: 'CORS_ORIGIN', note: '前端与 API 不同域时填写，例如 https://magflow.example.com' },
  { key: 'QBIT_URL', note: 'qBittorrent WebUI 地址，例如 http://qbittorrent:8080' },
  { key: 'QBIT_USERNAME / QBIT_PASSWORD', note: 'qBittorrent 登录凭据' },
  { key: 'QBIT_SAVE_PATH', note: '可选，qBittorrent 内的保存目录' },
];

export function SettingsPage() {
  return (
    <>
      <PageHeader title="设置" subtitle="运行参数来自环境变量，修改后重启容器生效" />

      <section className="card">
        <h3 className="card-title">服务端环境变量</h3>
        <table className="table">
          <thead>
            <tr>
              <th>变量</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {ENV_ROWS.map((row) => (
              <tr key={row.key}>
                <td className="mono">{row.key}</td>
                <td>{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">
          qBittorrent 未配置时，刷新任务仍会记录命中资源，但不会自动添加下载。
        </p>
      </section>

      <section className="card">
        <h3 className="card-title">安全</h3>
        <ul className="plain-list">
          <li>首个注册用户自动成为管理员，之后公开注册默认关闭，成员由管理员创建。</li>
          <li>
            登录令牌 15 分钟过期，刷新令牌 30 天且单次使用；检测到重复使用会吊销该用户全部会话。
          </li>
          <li>站点 API Key、网盘密码、通知 Token 只存服务端数据库，前端只显示脱敏摘要。</li>
          <li>本系统不内置任何资源站点，请只接入你有权访问的索引源，并对下载内容自负合规责任。</li>
        </ul>
      </section>
    </>
  );
}
