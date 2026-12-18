import React from 'react';
import { PanelProps, dateTimeAsMoment } from '@grafana/data';
import { SimpleOptions } from 'types';
import { css, cx } from 'emotion';
import { stylesFactory } from '@grafana/ui';

interface Props extends PanelProps<SimpleOptions> {}

export const ExportDataPanel: React.FC<Props> = ({ options, data, width, height }) => {
  //const theme = useTheme();
  const styles = getStyles();
  const [startTime, setStartTime] = React.useState<number>(0);
  const [endTime, setEndTime] = React.useState<number>(0);
  const [pointIDs, setPointIDs] = React.useState<string[]>([]);
  const [instance, setInstance] = React.useState<string>('PPA');

  React.useEffect(() => {

    if (data.timeRange !== undefined && data.timeRange.from !== undefined) {
      setStartTime(dateTimeAsMoment(data.timeRange.from).valueOf());
    }

    if (data.timeRange !== undefined && data.timeRange.to !== undefined) {
      setEndTime(dateTimeAsMoment(data.timeRange.to).valueOf());
    }

if (!data.series || data.series.length === 0) {
  setPointIDs([]);
  return;
}    


    const pointIDs: string[] = [];
let instanceName = '';

data.series.forEach((series) => {
    const idField = series.fields.find(
        (field) => field.name === 'ID'
    );

    if (!idField || idField.values.length === 0) {
        return;
    }

    const rawID = String(idField.values[0]);
    const parts = rawID.split(':');

    if (parts.length !== 2) {
        console.warn('Invalid historian ID:', rawID);
        return;
    }

    const historianInstance = parts[0].trim();
    const measurementID = parts[1].trim();

    if (!historianInstance || !/^\d+$/.test(measurementID)) {
        console.warn('Invalid historian ID:', rawID);
        return;
    }

    if (instanceName && instanceName !== historianInstance) {
        console.warn(
            'Measurements from different historian instances:',
            rawID
        );
        return;
    }

    instanceName = historianInstance;
    pointIDs.push(measurementID);
});

setPointIDs([...new Set(pointIDs)]);
setInstance(instanceName || 'PPA');

  }, [data, options.Link]);

 async function handleClick(
	exportFormat: 'csv' | 'comtrade'
) {
	if (pointIDs.length === 0 || !startTime || !endTime) {
    	return;
	}
	let fileHandle: any = null;
	// Open Save As immediately while browser user activation is valid.
	if (exportFormat === 'comtrade') {
    	try {
        	fileHandle = await (window as any).showSaveFilePicker({
            	suggestedName: `openHistorian_${instance}_${Date.now()}.cff`,
            	types: [
                	{
                    	description: 'COMTRADE Combined File',
                    	accept: {
                        	'application/octet-stream': ['.cff'],
                    	},
                	},
            	],
        	});
    	} catch (error: any) {
        	if (error?.name === 'AbortError') {
            	return; // User cancelled Save As.
        	}
        	console.error('COMTRADE Save As failed:', error);
        	alert('Unable to open the COMTRADE Save As dialog.');
        	return;
    	}
	}
	try {

    	// Use the existing authenticated openHistorian session.
    	const apiBase = window.location.origin;
    	// Step 1: Obtain an export operation handle.
    	const beginUrl = new URL(
        	'/api/HistorianOperations/BeginDataExport',
        	apiBase
    	);
    	beginUrl.searchParams.set('startTime', String(startTime));
    	beginUrl.searchParams.set('endTime', String(endTime));
    	const beginResponse = await fetch(beginUrl.toString(), {
        	method: 'GET',
        	credentials: 'same-origin',
    	});
    	if (!beginResponse.ok) {
        	throw new Error(
            	`BeginDataExport failed: HTTP ${beginResponse.status}`
        	);
    	}
    	const operationHandle = Number(await beginResponse.json());
    	if (!Number.isSafeInteger(operationHandle)) {
        	throw new Error('Invalid export operation handle');
    	}
    	// Step 2: Build the native export request.
    	const frameRate =
        	options.RateBase === 'frames per minute'
            	? options.Rate / 60
            	: options.RateBase === 'frames per hour'
            	? options.Rate / 3600
            	: options.Rate;
    	const payload = {
        	FileFormat: exportFormat === 'csv' ? -1 : 0,
        	FileName: '',
        	InstanceName: instance,
        	PointIDs: pointIDs.map(Number),
        	StartTime: startTime,
        	EndTime: endTime,
        	OperationHandle: operationHandle,
        	FrameRate: frameRate,
        	FrameRateValue: options.Rate,
        	FrameRateUnit: 'frames-per-second',
        	AlignTimestamps: options.AlignTS,
        	MissingAsNaN: options.ExportNaN,
        	FillMissingTimestamps: options.MissingTS,
        	FirstTimestampBasedOn: 'exact-start-time',
        	Tolerance: 0.5,
        	TimeFormat: 'dd/MM/yyyy HH:mm:ss.fff',
        	TimeColumnHeader: 'Timestamp',
        	ColumnHeaderTemplate: '{PointTag}',
        	ColumnHeaders: '{PointTag}',
        	FileHeader: '',
        	Filters: [],
        	UseCFF: true,
        	ZipFileName: '',
    	};
    	// Step 3: Request the CSV.
    	const exportResponse = await fetch(
        	`${apiBase}/api/data.export`,
        	{
            	method: 'POST',
            	credentials: 'same-origin',
            	headers: {
                	'Content-Type': 'application/json',
            	},
            	body: JSON.stringify(payload),
        	}
    	);
    	if (!exportResponse.ok) {
        	throw new Error(
            	`Data export failed: HTTP ${exportResponse.status}`
        	);
    	}
// Step 4: Download the returned CSV.
// Preserve the native export response.
const exportData = await exportResponse.blob();
// COMTRADE: write directly to the file selected by the user.
if (exportFormat === 'comtrade') {
	if (!fileHandle) {
    	throw new Error('No COMTRADE destination selected');
	}
	const writable = await fileHandle.createWritable();
	try {
    	await writable.write(exportData);
    	await writable.close();
	} catch (error) {
    	await writable.abort().catch(() => {});
    	throw error;
	}
	console.log('COMTRADE CFF saved successfully');
	return;
}

const exportBlob = new Blob (
  [exportData],
  { type: 'text/csv;charset=utf-8'}
 );

const downloadUrl = URL.createObjectURL(exportBlob);
const link = document.createElement('a');
link.href = downloadUrl;
const disposition = exportResponse.headers.get('Content-Disposition');
const filenameMatch = disposition?.match(/filename="([^"]+)"/);
const defaultFilename =
	exportFormat === 'comtrade'
    	? 'openHistorian_Export.cff'
    	: 'openHistorian_Export.csv';
link.download = filenameMatch?.[1] || defaultFilename;


link.style.display = 'none';
document.body.appendChild(link);
console.log('Download filename:', link.download);
link.click();
console.log('Export format:', exportFormat);
console.log('Requested Filename:', link.download);
console.log(
  'Server filename:',
  exportResponse.headers.get('Content-Disposition')
);
setTimeout(() => {
	document.body.removeChild(link);
	URL.revokeObjectURL(downloadUrl);
}, 10000);




	} catch (error) {
    	console.error('openHistorian export failed:', error);
    	alert(
        	'Data export failed. Check the browser console for details.'
    	);
	}
}




  return (
    <div
      className={cx(
        styles.wrapper,
        css`
          width: ${width}px;
          height: ${height}px;
        `
      )}
    >
<div
	style={{
    	display: 'flex',
    	gap: '10px',
    	alignItems: 'center',
    	justifyContent: 'flex-start',
    	padding: '12px',
    	width: '100%',
    	boxSizing: 'border-box',
	}}
>
	{(['csv', 'comtrade'] as const).map((format) => {
    	const ready = 
        pointIDs.length > 0 &&
        startTime > 0 &&
        endTime > startTime;
    	const isComtrade = format === 'comtrade';
    	return (
        	<button
            	key={format}
            	type="button"
            	disabled={!ready}
            	onClick={() => handleClick(format)}
            	style={{
                	minWidth: '150px',
                	height: '38px',
                	padding: '0 16px',
                	backgroundColor: isComtrade
                    	? '#303846'
                    	: '#2563eb',
                	color: '#ffffff',
                	border: isComtrade
                    	? '1px solid #64748b'
                    	: '1px solid #2563eb',
                	borderRadius: '6px',
                	fontSize: '13px',
                	fontWeight: 600,
                	letterSpacing: '0.2px',
                	cursor: ready ? 'pointer' : 'not-allowed',
                	opacity: ready ? 1 : 0.45,
                	transition: 'background-color 0.15s ease',
            	}}
        	>
            	{isComtrade
                	? 'Export COMTRADE'
                	: 'Export CSV'}
        	</button>
    	);
	})}
</div>







    </div>
  );
};

const getStyles = stylesFactory(() => {
  return {
    wrapper: css`
      position: relative;
    `,
  };
});
