import { t } from '../i18n';

/** Placeholder: the step-by-step guide to the update process will be written here. */
export default function HowToUpdate() {
  return (
    <div className="wrap page">
      <div className="page-head">
        <h1>{t('How to update the spec data', '仕様データの更新手順')}</h1>
        <p className="lead">{t('A step-by-step guide to the update process is coming soon.', '更新作業の手順書は現在準備中です。')}</p>
      </div>
    </div>
  );
}
