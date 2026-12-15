/* global describe, test, expect, jest */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import HazardDetailModal from './HazardDetailModal';

describe('HazardDetailModal Expand to Area Perimeter action', () => {
  const baseHazard = {
    id: 12,
    name: 'Tetuan Initial Flood Pin',
    geometry_type: 'circle',
    radius_meters: 100,
    is_active: true,
    is_validated_by_cdrrmo: true,
  };

  test('shows Expand to Area Perimeter button for active circle and road_corridor hazards', () => {
    const circleHtml = renderToStaticMarkup(
      <HazardDetailModal
        hazard={baseHazard}
        onResolve={jest.fn()}
        onExpandToPerimeter={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(circleHtml).toContain('Expand to Area Perimeter');
    expect(circleHtml).toContain('Circle Radius');

    const corridorHtml = renderToStaticMarkup(
      <HazardDetailModal
        hazard={{ ...baseHazard, geometry_type: 'road_corridor' }}
        onResolve={jest.fn()}
        onExpandToPerimeter={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(corridorHtml).toContain('Expand to Area Perimeter');
    expect(corridorHtml).toContain('Road Path');
  });

  test('hides Expand to Area Perimeter for hazards already using perimeter, readOnly mode, or inactive hazards', () => {
    const perimeterHtml = renderToStaticMarkup(
      <HazardDetailModal
        hazard={{ ...baseHazard, geometry_type: 'perimeter' }}
        onResolve={jest.fn()}
        onExpandToPerimeter={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(perimeterHtml).not.toContain('Expand to Area Perimeter');
    expect(perimeterHtml).toContain('Area Perimeter');

    const readOnlyHtml = renderToStaticMarkup(
      <HazardDetailModal
        hazard={baseHazard}
        readOnly={true}
        onResolve={jest.fn()}
        onExpandToPerimeter={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(readOnlyHtml).not.toContain('Expand to Area Perimeter');

    const inactiveHtml = renderToStaticMarkup(
      <HazardDetailModal
        hazard={{ ...baseHazard, is_active: false }}
        onResolve={jest.fn()}
        onExpandToPerimeter={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(inactiveHtml).not.toContain('Expand to Area Perimeter');
  });
});
