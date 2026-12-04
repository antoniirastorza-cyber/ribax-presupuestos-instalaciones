import { useState, useRef, type ChangeEvent, type DragEvent } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertCircle,
  X,
  FileText,
  Clock,
} from 'lucide-react';
import {
  parseCsvTariff,
  parseExcelTariff,
  toMaterialResources,
  generateTariffCsvTemplate,
  type TariffColumnMapping,
  type TariffParseResult,
} from '../../lib/import/tariff-parser';
import { LocalMaterialRepository } from '../../services/storage/local-repository';
import { formatCurrency } from '../../lib/math/money';

interface TariffImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: (count: number) => void;
}

const materialRepo = new LocalMaterialRepository();

export function TariffImporterModal({
  isOpen,
  onClose,
  onImportSuccess,
}: TariffImporterModalProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<TariffParseResult | null>(null);
  const [mapping, setMapping] = useState<TariffColumnMapping>({
    referenceCol: '',
    descriptionCol: '',
    costPriceCol: '',
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    const csvContent = generateTariffCsvTemplate();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'plantilla_tarifas_ribax.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const processFile = async (file: File) => {
    setIsProcessing(true);
    setStatusMessage(null);
    setSelectedFile(file);

    try {
      let result: TariffParseResult;
      const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');

      if (isExcel) {
        result = await parseExcelTariff(file);
      } else {
        const text = await file.text();
        result = parseCsvTariff(text);
      }

      setParseResult(result);
      if (result.headers.length > 0) {
        setMapping({
          referenceCol: result.headers[0] || '',
          descriptionCol: result.headers[1] || '',
          costPriceCol: result.headers[2] || '',
          brandCol: result.headers.find((h) => h.toLowerCase().includes('marca')) || '',
          discountCol: result.headers.find((h) => h.toLowerCase().includes('dto') || h.toLowerCase().includes('descuento')) || '',
          unitCol: result.headers.find((h) => h.toLowerCase().includes('ud') || h.toLowerCase().includes('unidad')) || '',
        });
      }

      if (result.validRows === 0) {
        setStatusMessage({
          type: 'error',
          text: 'No se encontraron filas con descripción y precio válidos. Comprueba el formato de las columnas.',
        });
      }
    } catch (err) {
      console.error('Error al procesar archivo de tarifas:', err);
      setStatusMessage({
        type: 'error',
        text: 'Error al leer el archivo. Asegúrate de que es un archivo .csv o .xlsx válido.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleConfirmImport = async () => {
    if (!parseResult || parseResult.items.length === 0) return;

    setIsProcessing(true);
    try {
      const resources = toMaterialResources(parseResult.items);
      await materialRepo.saveBatch(resources);
      onImportSuccess(resources.length);
      onClose();
    } catch (err) {
      console.error('Error al guardar materiales en IndexedDB:', err);
      setStatusMessage({
        type: 'error',
        text: 'Ocurrió un error al guardar los materiales en la base de datos local.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs"
    >
      <div className="bg-card text-card-foreground border border-border rounded-xl shadow-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in-50 zoom-in-95">
        {/* Cabecera del Modal */}
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">Importar Catálogo de Tarifas</h2>
              <p className="text-xs text-muted-foreground">
                Soporta listas oficiales en CSV o Excel (Salvador Escoda, Rexel, Sonepar, etc.)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo del Modal */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Zona Drag & Drop */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border hover:border-primary/50 hover:bg-muted/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileInputChange}
              className="hidden"
            />
            <UploadCloud className="w-10 h-10 text-primary mx-auto mb-3" />
            <p className="text-sm font-semibold">
              {selectedFile ? selectedFile.name : 'Haz clic para seleccionar o arrastra aquí tu archivo'}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Archivos compatibles: <span className="font-mono font-medium">.csv</span> (separado por ; o ,) y{' '}
              <span className="font-mono font-medium">.xlsx</span>
            </p>
          </div>

          {/* Botón Descargar Plantilla */}
          <div className="flex items-center justify-between p-3.5 bg-muted/40 border border-border rounded-lg text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <FileText className="w-4 h-4 text-primary" />
              <span>¿No conoces el formato exacto? Descarga nuestra plantilla oficial limpia.</span>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-card border border-border hover:bg-muted text-foreground font-medium transition-colors shrink-0 shadow-2xs"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar plantilla CSV
            </button>
          </div>

          {/* Estado de carga */}
          {isProcessing && (
            <div className="flex items-center justify-center gap-2.5 py-4 text-muted-foreground text-sm">
              <Clock className="w-4 h-4 animate-spin text-primary" />
              <span>Procesando archivo y analizando columnas...</span>
            </div>
          )}

          {/* Mensaje de error/alerta */}
          {statusMessage && (
            <div
              className={`p-3.5 rounded-lg text-xs flex items-center gap-2 ${
                statusMessage.type === 'error'
                  ? 'bg-destructive/10 text-destructive border border-destructive/20'
                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
              }`}
            >
              {statusMessage.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Previsualización de Filas Parseadas */}
          {parseResult && parseResult.validRows > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span>
                    Artículos detectados: {parseResult.validRows} de {parseResult.totalRows} filas
                  </span>
                </h3>
              </div>

              {/* Mapeo de Columnas */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 bg-card border border-border rounded-lg text-xs">
                <div>
                  <label className="block text-muted-foreground font-semibold mb-1">Columna Referencia</label>
                  <select
                    value={mapping.referenceCol}
                    onChange={(e) => setMapping((prev) => ({ ...prev, referenceCol: e.target.value }))}
                    className="w-full p-1.5 rounded border border-border bg-background text-foreground"
                  >
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-muted-foreground font-semibold mb-1">Columna Descripción</label>
                  <select
                    value={mapping.descriptionCol}
                    onChange={(e) => setMapping((prev) => ({ ...prev, descriptionCol: e.target.value }))}
                    className="w-full p-1.5 rounded border border-border bg-background text-foreground"
                  >
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-muted-foreground font-semibold mb-1">Columna PVP Tarifa</label>
                  <select
                    value={mapping.costPriceCol}
                    onChange={(e) => setMapping((prev) => ({ ...prev, costPriceCol: e.target.value }))}
                    className="w-full p-1.5 rounded border border-border bg-background text-foreground"
                  >
                    {parseResult.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Muestra de los primeros 5 artículos */}
              <div className="border border-border rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/60 text-muted-foreground border-b border-border">
                    <tr>
                      <th className="p-2.5 font-semibold">Ref.</th>
                      <th className="p-2.5 font-semibold">Descripción</th>
                      <th className="p-2.5 font-semibold">PVP</th>
                      <th className="p-2.5 font-semibold">Dto.</th>
                      <th className="p-2.5 font-semibold">Neto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {parseResult.items.slice(0, 5).map((item, idx) => (
                      <tr key={idx} className="hover:bg-muted/20">
                        <td className="p-2.5 font-mono text-muted-foreground">{item.code}</td>
                        <td className="p-2.5 font-medium truncate max-w-[200px]">{item.name}</td>
                        <td className="p-2.5">{formatCurrency(item.costPrice)}</td>
                        <td className="p-2.5 text-muted-foreground">{item.supplierDiscount}%</td>
                        <td className="p-2.5 font-semibold text-primary">{formatCurrency(item.netCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parseResult.items.length > 5 && (
                  <div className="p-2 text-center text-[11px] text-muted-foreground bg-muted/20 border-t border-border">
                    ... y {parseResult.items.length - 5} artículos más listos para incorporar.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Pie del Modal con Acciones */}
        <div className="flex items-center justify-end gap-3 p-4 border-t border-border bg-card">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!parseResult || parseResult.validRows === 0 || isProcessing}
            onClick={handleConfirmImport}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
          >
            {isProcessing ? 'Guardando en catálogo...' : `Importar ${parseResult?.validRows || 0} artículos`}
          </button>
        </div>
      </div>
    </div>
  );
}
